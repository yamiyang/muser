import { publicExample } from './starter.mjs';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { compare } from '../test/visual/compare.mjs';
import { rmSync, readFileSync, existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import ts from 'typescript';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const url = process.env.MOTMOT_SITE_URL ?? new URL('./index.html', import.meta.url).href;
if (process.argv.includes('--update-images') && (process.env.CI || process.env.MOTMOT_SITE_URL)) {
  throw new Error('Update approved images only from a local build.');
}
const req = createRequire(import.meta.url);
const releaseVersion = req('motmot/package.json').version;
const catalogCode = await build({
  entryPoints: ['src/catalog.ts'],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  write: false,
  external: ['motmot-ui/layers'],
});
function catalog(lang) {
  const library = {};
  const endpoint = new URL(url);
  endpoint.searchParams.set('lang', lang);
  new Function('exports', 'module', 'require', 'window', 'location', catalogCode.outputFiles[0].text)(
    library,
    library,
    req,
    {},
    { href: endpoint.href }
  );
  return library.exports;
}
const { demos } = catalog('zh');

let browser;
before(async () => {
  // Keep WebGL software-backed and 2D rasterization deterministic on headless hosts.
  browser = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-accelerated-2d-canvas'],
  });
});
after(async () => browser?.close());

function watchLabels(omitGlyphs) {
  window.painted = [];
  window.labels = new Map();
  for (const ctx of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
    const text = ctx.prototype.fillText;
    ctx.prototype.fillText = function (s, ...args) {
      window.painted.push(String(s));
      if (this.canvas.id === 'site') window.labels.set(s, args.slice(0, 2));
      if (!omitGlyphs) return text.call(this, s, ...args);
    };
  }
}

async function open(t, route = '', width = 1360, height = 900, touch = false, geometryOnly = false) {
  const p = await browser.newPage({
    viewport: { width, height },
    locale: 'zh-CN',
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
  await p.addInitScript(watchLabels, geometryOnly);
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
async function tapLabel(p, label) {
  await p.waitForFunction((s) => window.labels.has(s), label);
  await p.touchscreen.tap(...(await p.evaluate((s) => window.labels.get(s), label)));
}
// Canvas pages draw only the current strip. Read down the page to reach later examples.
async function readGuide(p, text) {
  await settle(p);
  const [length, step] = await p.evaluate(() => [document.documentElement.scrollHeight, innerHeight - 100]);
  for (let y = step; y < length; y += step) {
    if (await p.evaluate((s) => window.painted.includes(s), text)) return;
    await p.evaluate((y) => scrollTo(0, y), y);
    await settle(p);
  }
  await painted(p, text);
}
// Use the actual title location, accounting for prepainted strips on touch devices.
async function positionCard(p, label, y) {
  await readGuide(p, label);
  await p.evaluate(({ label, y }) => {
    const top = document.querySelector('#site').getBoundingClientRect().top;
    scrollBy(0, top + window.labels.get(label)[1] - y);
  }, { label, y });
  await settle(p);
  const actual = await p.evaluate((label) => {
    const top = document.querySelector('#site').getBoundingClientRect().top;
    return top + window.labels.get(label)[1];
  }, label);
  assert.ok(Math.abs(actual - y) < 1, label + ' at ' + actual + ', expected ' + y);
}

// The home sampler is a stable six-card composition. Keep the raster and
// interaction probes anchored to it when the full catalog changes order.
async function openSampler(t, geometryOnly = false) {
  const p = await open(t, 'home', 1360, 900, false, geometryOnly);
  await positionCard(p, '输入框', 317);
  return p;
}

async function route(p, key) {
  await p.evaluate((k) => {
    window.painted = [];
    location.hash = '/' + k;
  }, key);
  await settle(p);
}
test('the directory covers each concrete UI export once, with bilingual names and category links', () => {
  const ui = req('motmot-ui/layers');
  const { Element, RenderNode } = req('motmot/core');
  const publicNames = Object.keys(ui).filter(
    (key) => ui[key]?.prototype instanceof RenderNode
  );
  assert.equal(publicNames.length, 66);
  const layers = new Set([...Object.values(ui), ...Object.values(req('motmot-ui'))].map((entry) => entry?.surface));
  for (const name of publicNames) {
    assert.equal(ui[name].prototype instanceof Element, false, name);
    assert.ok(layers.has(ui[name]), name + ' must be backed by a functional layer');
  }
  for (const language of ['zh', 'en']) {
    const { demos, groups, groupPath, matches } = catalog(language);
    assert.deepEqual(demos.map((d) => d.key).sort(), publicNames.sort());
    assert.deepEqual([...new Set(demos.map((d) => d.group))].sort(), [...groups].sort());
    for (const demo of demos) {
      assert.equal(groupPath(demo.group), 'components/' + demo.group);
      assert.ok([demo.key, ...demo.names].every((name) => matches(demo, name)));
    }
    for (const [alias, key] of [
      ['Modal', 'Dialog'],
      ['one-time code', 'InputOTP'],
      ['Accordion', 'Collapse'],
      ['分栏', 'Splitter'],
      ['ComboBox', 'AutoComplete'],
    ]) {
      assert.ok(
        demos.some((d) => d.key === key && matches(d, alias)),
        alias
      );
    }
  }
});
// Follow the real canvas, including the prepainted strip used on phones.
// Track left-aligned titles only, since the filter buttons repeat the group names.
for (const [lang, width] of [['zh', 1360], ['en', 390]]) {
  test('All follows the category tabs and keeps every control with its group / ' + lang, async (t) => {
    const { groups, sections, demos } = catalog(lang);
    const expected = groups.flatMap((id) => [
      sections[id],
      ...demos.filter((d) => d.group === id).map((d) => d.label),
    ]);
    const p = await open(t, 'components', width, 844, width < 500);
    await p.addInitScript((names) => {
      const titles = new Set(names);
      window.galleryTitles = new Set();
      const ctx = CanvasRenderingContext2D.prototype, fill = ctx.fillText;
      ctx.fillText = function (s, ...args) {
        if (this.canvas.id === 'site' && this.textAlign === 'left' && titles.has(s)) window.galleryTitles.add(s);
        return fill.call(this, s, ...args);
      };
    }, expected);
    const target = new URL(url);
    target.searchParams.set('lang', lang);
    target.hash = '/components';
    await p.goto(target.href);
    await settle(p);
    const length = await p.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 700; y < length; y += 700) {
      await p.evaluate((top) => scrollTo(0, top), y);
      await settle(p);
    }
    assert.deepEqual(await p.evaluate(() => [...window.galleryTitles]), expected);
  });
}
test('the 3D kit opens on demand from the catalog and appears in search', async (t) => {
  const p = await open(t, 'components', 390, 844, true);
  await p.evaluate(() => {
    window.open = (href) => { window.openedKit = href; };
  });
  await tapLabel(p, '3D 组件');
  await p.waitForFunction(() => window.openedKit);
  const target = new URL(await p.evaluate(() => window.openedKit));
  assert.ok(target.pathname.endsWith('/three/components/'));
  assert.equal(target.searchParams.get('lang'), 'zh');
  await p.keyboard.press('Control+k');
  await p.waitForSelector('textarea', { state: 'attached' });
  await p.keyboard.insertText('BarSeries3D');
  await painted(p, 'motmot-three');
});

test('the component directory links every group and supports keyboard search across languages', async (t) => {
  const p = await open(t, 'components');
  const clickText = async (word) => {
    const [x, y] = await p.evaluate((word) => window.labels.get(word), word);
    await click(p, x, y);
  };
  await clickText('分类索引');
  await p.waitForURL(/#\/components\/overview$/);
  await readGuide(p, '生态包');
  const missing = await p.evaluate(
    (names) => names.filter((name) => !window.painted.includes(name)),
    [...demos.map((d) => d.key), ...Object.values(catalog('zh').sections)]
  );
  assert.deepEqual(missing, []);
  await p.keyboard.press('Control+k');
  await p.waitForSelector('textarea', { state: 'attached' });
  await p.keyboard.insertText('one time code');
  await settle(p);
  await clickText('验证码输入');
  await p.waitForURL(/#\/components\/InputOTP$/);
  await clickText('返回组件库');
  await p.waitForURL(/#\/components\/forms$/);
  await p.reload();
  await painted(p, '选择器');
  await clickText('布局');
  await p.waitForURL(/#\/components\/layout$/);
  await painted(p, '分割面板');
  await clickText('全部');
  await p.waitForURL(/#\/components$/);
  await p.keyboard.press('Control+k');
  await p.waitForSelector('textarea', { state: 'attached' });
  await p.keyboard.insertText('表格');
  await painted(p, '虚拟表格');
  await clickText('虚拟表格');
  await p.waitForURL(/#\/examples\/table$/);
});
test('the narrow directory keeps headings clear of navigation and opens detail by touch', async (t) => {
  const p = await open(t, 'components/overview', 320, 720, true);
  await tapLabel(p, '按钮组');
  await p.waitForURL(/#\/components\/ButtonGroup$/);
  await painted(p, '返回组件库');
  await tapLabel(p, '分类索引');
  await p.waitForURL(/#\/components\/overview$/);
  await p.addInitScript(() => {
    const proto = CanvasRenderingContext2D.prototype,
      fill = proto.fillText;
    window.positions = {};
    proto.fillText = function (text, x, y, ...rest) {
      if (this.canvas.id === 'site' && ['Canvas Motion', 'Directory'].includes(text) && y < 160) {
        const width = this.measureText(text).width;
        window.positions[text] = this.textAlign === 'center' ? x - width / 2 : x + width;
      }
      return fill.call(this, text, x, y, ...rest);
    };
  });
  const english = new URL(url);
  english.searchParams.set('lang', 'en');
  english.hash = '/components/canvas';
  await p.goto(english.href);
  await painted(p, 'Directory');
  const pos = await p.evaluate(() => window.positions);
  assert.ok(pos['Canvas Motion'] + 30 < pos.Directory, JSON.stringify(pos));
  await tapLabel(p, 'Directory');
  await p.waitForURL(/#\/components\/overview$/);
  await painted(p, 'Previews');
  await p.keyboard.press('Control+k');
  await p.waitForSelector('textarea', { state: 'attached' });
  await p.keyboard.insertText('对话框');
  await painted(p, 'Dialog');
  await tapLabel(p, 'Dialog');
  await p.waitForURL(/#\/components\/Dialog$/);
});
test('all published TypeScript snippets typecheck against the actual package declarations', () => {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const files = new Map();
  for (const lang of ['zh', 'en']) {
    const { demos, snippet } = catalog(lang);
    for (const d of demos) {
      for (const mode of ['tsx', 'ts', 'element']) {
        const file = lang + '-' + d.key + '-' + mode + (mode === 'tsx' ? '.tsx' : '.ts');
        const source = snippet(d, mode);
        if (mode !== 'element') {
          assert.match(source, /^import \{ component, createApp, .+ \} from 'motmot';/);
          assert.doesNotMatch(source, /from 'motmot-ui/);
        }
        files.set(path.join(dir, file), source);
      }
    }
  }
  assert.equal(files.size, demos.length * 6);
  const root = path.resolve(dir, '..');
  for (const repo of ['.', 'packages/native', 'packages/motmot-ui', 'packages/motmot-table', 'packages/motmot-text', 'packages/motmot-layout', 'packages/motmot-react', 'packages/vite-plugin-motmot']) {
    const base = path.join(root, repo);
    for (const file of ['README.md', 'README_CN.md']) {
      const markdown = readFileSync(path.join(base, file), 'utf8');
      for (const [, href] of markdown.matchAll(/\]\(([^)]+)\)/g)) {
        if (!/^(?:https?:|#)/.test(href)) {
          assert.ok(existsSync(path.resolve(base, href.split('#')[0])), repo + '/' + file + ' -> ' + href);
        }
      }
    }
  }
  const config = {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
    jsx: ts.JsxEmit.ReactJSX,
    jsxImportSource: 'motmot',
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
test('The standalone board moves a cached block and repaints it on a color change', async (t) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 740 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(3500);
  const lesson = process.env.MOTMOT_SITE_URL
    ? new URL('blocks/', url)
    : new URL('../examples/blocks/index.html', import.meta.url);
  lesson.searchParams.set('lang', 'zh');
  await page.goto(lesson.href);
  const canvas = page.locator('canvas');
  const sample = () =>
    page.evaluate(() => {
      const c = document.querySelector('canvas');
      const ctx = c.getContext('2d');
      const at = (x, y) => Array.from(ctx.getImageData(x * 2, y * 2, 1, 1).data).slice(0, 3);
      return [
        Number(document.getElementById('container').textContent),
        Number(document.getElementById('block').textContent),
        at(20, 20),
        at(180, 100),
      ];
    });
  const orange = [239, 88, 30],
    blue = [50, 104, 220],
    white = [255, 255, 255];
  const clickBlock = async () => {
    await canvas.click({ position: { x: 180, y: 100 } });
    await settle(page);
  };
  assert.deepEqual(await sample(), [1, 1, orange, white]);
  await clickBlock();
  assert.deepEqual(await sample(), [2, 1, white, orange]);
  await clickBlock();
  assert.deepEqual(await sample(), [3, 2, white, blue]);
  await page.locator('#language').click();
  await page.waitForURL(/lang=en/);
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.deepEqual(await sample(), [1, 1, orange, white]);
});

test('Native gallery entries mount, draw and unmount on a real canvas', async (t) => {
  // Compile the exact copied modules together, then isolate each in its own canvas.
  const { demos, snippet } = catalog('zh');
  const files = new Map();
  for (const d of demos)
    for (const mode of ['tsx', 'ts']) files.set('entry:' + d.key + '.' + mode, snippet(d, mode));
  const names = [...files.keys()];
  const script = await build({
    stdin: {
      contents: "import { Element } from 'motmot/core';" +
        "Element.prototype.buildRenderer = () => { throw Error('UI used the class adapter') };" +
        'window.entries = [' + names.map((name) => '()=>import("' + name + '")').join(',') + '];',
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    jsx: 'automatic',
    jsxImportSource: 'motmot',
    plugins: [
      {
        name: 'gallery',
        setup(builder) {
          builder.onResolve({ filter: /^entry:/ }, (args) => ({ namespace: 'gallery', path: args.path }));
          builder.onLoad({ filter: /.*/, namespace: 'gallery' }, (args) => ({
            contents: files.get(args.path) + '\nexport {app};',
            loader: args.path.endsWith('tsx') ? 'tsx' : 'ts',
            resolveDir: process.cwd(),
          }));
        },
      },
    ],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.route('https://yamiyang.github.io/kinyo/media/*', (route) =>
    route.fulfill({ path: 'media/' + path.basename(route.request().url()) })
  );
  await page.addScriptTag({ content: script.outputFiles[0].text });
  await page.evaluate(async (names) => {
    for (const [i, mount] of window.entries.entries()) {
      const canvas = document.createElement('canvas');
      document.body.replaceChildren(canvas);
      const { app } = await mount();
      try {
        await app.flush();
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
        if (!pixels.data.some((b) => b)) throw Error('Empty canvas for ' + names[i]);
      } finally {
        app.unmount();
      }
    }
  }, names);
});

test('Component details copy the selected native or layer entry point', async (t) => {
  const p = await open(t, 'components/Select');
  const { demos, snippet } = catalog('zh');
  const select = demos.find((d) => d.key === 'Select');
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text;
        },
      },
    });
  });
  for (const [mode, label] of [
    ['tsx', 'JSX'],
    ['ts', '纯 TS'],
    ['element', 'Layer'],
  ]) {
    await painted(p, label);
    await click(p, ...(await p.evaluate((label) => window.labels.get(label), label)));
    await click(p, ...(await p.evaluate(() => window.labels.get('复制'))));
    assert.equal(await p.evaluate(() => window.copied), snippet(select, mode, 'npm'));
  }
});

test('Native tutorial runs the copied TS and JSX modules, updates one painter and downloads the starter', async (t) => {
  const p = await open(t, 'docs');
  await painted(p, '画一条会变化的曲线');
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text;
        },
      },
    });
  });
  const label = (key) => p.evaluate((key) => window.labels.get(key), key);
  const counts = () =>
    p.evaluate(() =>
      window.painted
        .filter((s) => /^\d+$/.test(s))
        .slice(-3)
        .map(Number)
    );
  const [cx, cy] = await label('画笔执行');
  const tile = () =>
    p.screenshot({ clip: { x: Math.floor(cx - 100), y: cy - 275, width: 200, height: 140 } });
  for (const [mode, file] of [
    ['原生 JSX', 'demo.tsx'],
    ['纯 TS', 'plain.ts'],
  ]) {
    await click(p, ...(await label(mode)));
    await painted(p, file);
    // Demo and Button each render once. Only Wave draws again on click.
    assert.deepEqual(await counts(), [2, 1, 1]);
    const before = await tile();
    await click(p, cx, cy - 74);
    await p.waitForFunction(() => window.painted.filter((s) => /^\d+$/.test(s)).slice(-2)[0] === '2');
    assert.deepEqual(await counts(), [2, 2, 1]);
    assert.ok(!before.equals(await tile()));
    await click(p, cx, cy - 224);
    await p.waitForFunction(() => window.painted.filter((s) => /^\d+$/.test(s)).slice(-2)[0] === '3');
    assert.deepEqual(await counts(), [2, 3, 1]);
    const [, codeY] = await label(file);
    await click(p, 1220, codeY);
    assert.equal(await p.evaluate(() => window.copied), publicExample(readFileSync('src/lesson/' + file, 'utf8')).trim());
  }
  const [download] = await Promise.all([
    p.waitForEvent('download'),
    click(p, ...(await label('下载入门项目'))),
  ]);
  assert.equal(download.suggestedFilename(), 'kinyo-starter.zip');
  assert.equal(await download.failure(), null);
  await readGuide(p, 'npm run dev:ts');
  await readGuide(p, 'main.ts');
  await readGuide(p, 'curve.ts');
  await route(p, 'docs/lifecycle');
  await painted(p, 'main.ts');
  await route(p, 'docs/start');
  await painted(p, 'demo.tsx');
  assert.deepEqual(await counts(), [2, 1, 1]);
});

test('Touch docs navigate to keyed native counters and the painter guide in both languages', async (t) => {
  const p = await open(t, 'docs/start', 375, 824, true);
  for (const lang of ['zh', 'en']) {
    const zh = lang === 'zh';
    await p.goto(url + '?lang=' + lang + '#/docs/start');
    await settle(p);
    const menu = zh ? '章节目录' : 'Contents';
    const [x, y] = await p.evaluate((s) => window.labels.get(s), zh ? '画笔执行' : 'Draws');
    await p.touchscreen.tap(x, y - 185);
    await painted(p, '2');
    await tapLabel(p, menu);
    await settle(p);
    await p.evaluate(() => {
      const proto = CanvasRenderingContext2D.prototype;
      const draw = proto.drawImage;
      proto.drawImage = function (image, ...args) {
        if (this.canvas.id === 'site' && args[2] === 280 && args[3] === 96) {
          window.pairY = args[1] + this.canvas.getBoundingClientRect().top;
        }
        return draw.call(this, image, ...args);
      };
    });
    await tapLabel(p, zh ? '组件与布局' : 'Components');
    await p.waitForURL(/#\/docs\/component$/);
    await painted(p, 'A · 0');
    const swap = zh ? '交换位置' : 'Swap positions';
    await painted(p, swap);
    const top = await p.evaluate(() => window.pairY + 21);
    await p.touchscreen.tap(74, top);
    await painted(p, 'A · 1');
    await p.touchscreen.tap(74, top + 54);
    await settle(p);
    await p.touchscreen.tap(219, top);
    await painted(p, 'A · 2');
    await tapLabel(p, menu);
    await settle(p);
    await tapLabel(p, zh ? '自定义画笔' : 'Painters');
    await p.waitForURL(/#\/docs\/painter$/);
    await painted(p, 'curve.ts');
    await readGuide(p, zh ? '打开曲线编辑器' : 'Open curve editor');
  }
});

test('The homepage wave mounts on demand and examples link to the two localized native apps', async (t) => {
  const p = await open(t, 'home');
  await positionCard(p, '@kinyo/ui', 210);
  const [x, y] = await p.evaluate(() => window.labels.get('画笔执行'));
  await click(p, x, y - 200);
  await p.waitForFunction(() => window.labels.get('2')?.[0] === window.labels.get('画笔执行')[0]);
  await click(p, ...(await p.evaluate(() => window.labels.get('查看完整教程'))));
  await p.waitForURL(/#\/docs\/start$/);
  await painted(p, 'demo.tsx');
  await route(p, 'examples/profile');
  await readGuide(p, '原生应用示例');
  await p.evaluate(() => {
    window.open = (href) => {
      window.opened = href;
    };
  });
  for (const [name, path] of [
    ['曲线编辑器 · JSX', 'curves.html'],
    ['会话界面 · TS', 'chat.html'],
  ]) {
    await click(p, ...(await p.evaluate((s) => window.labels.get(s), name)));
    const target = new URL(await p.evaluate(() => window.opened));
    const file = new URL(url).protocol === 'file:' && path === 'chat.html' ? 'index.html' : path;
    assert.equal(target.pathname.split('/').pop(), file);
    assert.equal(target.searchParams.get('lang'), 'zh');
  }
});

test('The tutorial counts real paints through movement, recoloring and a cache comparison', async (t) => {
  const p = await open(t, 'docs/blocks');
  const stage = async (title, counts, pixel, color) => {
    await painted(p, title);
    const result = await p.evaluate(([x, y]) => {
      const ctx = document.querySelector('#site').getContext('2d');
      return [
        window.painted
          .filter((s) => /^\d+$/.test(s))
          .slice(-2)
          .map(Number),
        Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3),
      ];
    }, pixel);
    assert.deepEqual(result, [counts, color]);
  };
  const orange = [239, 88, 30],
    blue = [50, 104, 220];
  await stage('首次绘制', [1, 1], [410, 310], orange);
  await click(p, 585, 409);
  await stage('复用了积木', [2, 1], [570, 390], orange);
  await painted(p, '  .paste({ x: 170, y: 90 });');
  await click(p, 585, 409);
  await stage('积木换色了', [3, 2], [570, 390], blue);
  await click(p, 400, 258);
  await stage('已关闭缓存', [3, 2], [570, 390], blue);
  await click(p, 425, 409);
  await stage('两者都重画了', [4, 3], [410, 390], blue);
  await painted(p, '完成');
  await click(p, 400, 258);
  await click(p, 1127, 38);
  await p.mouse.move(550, 350);
  await settle(p);
  await stage('已开启缓存', [4, 3], [410, 390], blue);
  await click(p, 670, 258);
  await stage('首次绘制', [1, 1], [410, 310], orange);
});

test('The tutorial exports an editable main.ts from the reader’s choices', async (t) => {
  const p = await open(t, 'docs/blocks');
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text;
        },
      },
    });
  });
  // Text metrics vary across platforms. Follow the centers of the chapter labels.
  const chapter = async (label) => {
    const [x, y] = await p.evaluate((label) => window.labels.get(label), label);
    await click(p, x, y);
  };
  const source = publicExample(readFileSync(new URL('../examples/blocks/main.ts', import.meta.url), 'utf8'));
  await click(p, 1215, 655);
  assert.equal(await p.evaluate(() => window.copied), source);
  await chapter('2  画积木');
  await p.evaluate(() => scrollTo(0, 540));
  await settle(p);
  await click(p, 1205, 325);
  await painted(p, 'radius = 14');
  await chapter('3  放入容器');
  await click(p, 1125, 308);
  await painted(p, 'x = 80');
  await chapter('4  响应点击');
  await click(p, 1125, 315);
  await painted(p, 'type = bubble');
  await click(p, 1215, 118);
  assert.equal(
    await p.evaluate(() => window.copied),
    source.replace('28, 28, 6]', '28, 28, 14]').replace('state = { x: 0,', 'state = { x: 80,')
  );
  await chapter('5  接入项目');
  await painted(p, `npm install https://yamiyang.github.io/kinyo/downloads/kinyo-ui-${releaseVersion}.tgz`);
  await painted(p, 'npx esbuild main.ts --bundle --outfile=app.js');
});

test('The block tutorial also works by touch and resets when leaving the guide', async (t) => {
  const p = await open(t, 'docs/blocks', 375, 820, true);
  const y = await p.evaluate(() => window.labels.get('积木缓存')[1] + 144);
  await p.touchscreen.tap(226, y);
  await painted(p, '复用了积木');
  await p.touchscreen.tap(226, y);
  await painted(p, '积木换色了');
  await route(p, 'docs/compose');
  await painted(p, '两份独立的绘制图层');
  await route(p, 'docs/blocks');
  await painted(p, '首次绘制');
  await painted(p, '1 / 3');
});

test('Kinyo onboarding chapters render in both locales', async (t) => {
  const chapters = [
    ['setup', '运行第一个组件', 'Run your first component'],
    ['state', '一份状态，多个读者', 'One signal, multiple readers'],
    ['styles', '用布局组件组织界面', 'Compose layouts'],
    ['events', '让输入设备共享一套操作', 'Share actions across input devices'],
    ['layers', '给自绘控件独立状态', 'Give a drawing its own state'],
    ['skill', '用 Kinyo Skill 写应用', 'Build with the Kinyo Skill'],
    ['migration', '切换到 @kinyo/ui', 'Switch to @kinyo/ui'],
  ];
  const page = await open(t, 'docs/start');
  for (const [key, zh] of chapters) {
    await route(page, 'docs/' + key);
    await painted(page, zh);
  }
  for (const [key, , en] of chapters) {
    await page.goto(url + '?lang=en#/docs/' + key);
    await painted(page, en);
  }
});


test('Canvas docs paint syntax colors together while keeping complete source lines', async (t) => {
  for (const [width, height] of [[1360, 900], [375, 824]]) {
    const p = await open(t, 'docs/setup', width, height, width < 600);
    await p.addInitScript(() => {
      const stops = new WeakMap();
      window.codePaints = new Map();
      const add = CanvasGradient.prototype.addColorStop;
      CanvasGradient.prototype.addColorStop = function (offset, color) {
        const colors = stops.get(this) ?? [];
        colors.push(color);
        stops.set(this, colors);
        return add.call(this, offset, color);
      };
      for (const ctx of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
        const paint = ctx.prototype.fillText;
        ctx.prototype.fillText = function (text, ...args) {
          const colors = stops.get(this.fillStyle);
          if (colors) window.codePaints.set(text, [...new Set(colors)]);
          return paint.call(this, text, ...args);
        };
      }
    });
    await p.reload();
    await readGuide(p, 'greeting.tsx');
    await p.waitForFunction(() => [...window.codePaints].some(([line, colors]) =>
      line.includes('const Greeting') && colors.length >= 2
    ));
    const rows = await p.evaluate(() => [...window.codePaints.keys()]);
    assert.ok(rows.some(line => line.includes('const Greeting = component')), rows.join('\n'));
  }
});

test('The ecosystem guide connects submodule setup, controls and the sortable grid', async (t) => {
  const p = await open(t, 'docs/ecosystem');
  await painted(p, `npm install https://yamiyang.github.io/kinyo/downloads/kinyo-ui-${releaseVersion}.tgz`);
  await readGuide(p, '接入已有项目');
  await readGuide(p, '配置原生 JSX');
  await route(p, 'docs/form');
  await readGuide(p, '焦点与输入');
  await route(p, 'docs/table');
  await readGuide(p, '只画可见行');
  await readGuide(p, "    data: sortRows(rows, sort, 'zh-CN'),");
  await p.goto(url + '?lang=en#/docs/table');
  await readGuide(p, 'Paint the viewport');
  await readGuide(p, "    data: sortRows(rows, sort, 'en'),");
});

// The sculpture now follows the controls, below the first viewport. Anchor
// both the image comparison and the controls to the visible caption.
async function revealSculpture(p) {
  await readGuide(p, '01 / 03');
  // The device above the gallery changes height with the viewport. Keep the
  // entire sculpture below the fixed navigation for the pixel comparisons.
  await p.evaluate(() => scrollBy(0, window.labels.get('01 / 03')[1] - innerHeight * 0.68));
  await settle(p);
  const [x, y] = await p.evaluate(() => window.labels.get('01 / 03'));
  const width = 1180 * 0.49;
  const next = x + 0.8 * width - 14;
  const clip = {
    x: Math.round(x - width * 0.1),
    y: Math.round(y + 22 - 1180 * 0.37),
    width: Math.round(width),
    height: Math.round(1180 * 0.37 - 43),
  };
  return { clip, y, next, pause: next - 40 };
}
async function openTutorial(p) {
  await p.evaluate(() => scrollTo(0, 0));
  await settle(p);
  await click(p, ...(await p.evaluate(() => window.labels.get('互动教程'))));
  await painted(p, '画一条会变化的曲线');
}

test('one visual canvas and its semantics, theme, live sculpture controls and routing', async (t) => {
  const p = await open(t);
  assert.deepEqual(
    await p.evaluate(() => [...document.body.children].filter((e) => e.offsetWidth)
      .map((e) => e.matches('[data-motmot-mirror]') ? 'SEMANTICS' : e.tagName)),
    ['CANVAS', 'SEMANTICS']
  );
  await painted(p, '互动教程');
  const background = () =>
    p.evaluate(() => Array.from(document.querySelector('#site').getContext('2d').getImageData(0, 0, 1, 1).data));
  assert.deepEqual(await background(), [245, 245, 242, 255]);
  await click(p, 1127, 38);
  assert.deepEqual(await background(), [16, 16, 16, 255]);
  await readGuide(p, '全部 ' + demos.length + ' 个组件');
  const { next, y } = await revealSculpture(p);
  await click(p, next, y);
  await painted(p, '波浪');
  await openTutorial(p);
  await click(p, ...(await p.evaluate(() => window.labels.get('组件与布局'))));
  await painted(p, '同一个组件，两份独立状态');
  await click(p, ...(await p.evaluate(() => window.labels.get('组件库'))));
  await p.waitForURL(/#\/components$/);
  await click(p, ...(await p.evaluate(() => window.labels.get('表单'))));
  await p.waitForURL(/#\/components\/forms$/);
  await click(p, ...(await p.evaluate(() => window.labels.get('输入框'))));
  await painted(p, '返回组件库');
  assert.ok(p.url().endsWith('/components/Input'));
});
test('Kinyo 2D opens from the homepage with the orange Canvas title and a live layer stack', async (t) => {
  const p = await open(t);
  await painted(p, 'Kinyo 2D');
  await click(p, ...(await p.evaluate(() => window.labels.get('Kinyo 2D'))));
  await p.waitForURL(/#\/2d$/);
  await painted(p, 'v' + req('../package.json').version);
  await painted(p, '交互式界面');
  await painted(p, 'Kinyo 是一个基于 TypeScript 的 Canvas 2D 组件框架。');
  await painted(p, '螺旋');
  await settle(p);
  const [x, y] = await p.evaluate(() => window.labels.get('01 / 03'));
  assert.ok(y > 300 && y < p.viewportSize().height);
  // Count the orange word and the artwork separately, excluding navigation and captions.
  const half = p.viewportSize().width / 2;
  const title = await ink(p, 0, 80, half, y - 110);
  const stack = await ink(p, half, 80, half, y - 110);
  assert.ok(title.orange > 1200 && stack.orange > 30000, JSON.stringify({ title, stack }));
  const next = x + 0.8 * 1180 * 0.49 - 14;
  await click(p, next, y);
  await painted(p, '波浪');
  await click(p, next, y);
  await painted(p, '轨道');
  await click(p, ...(await p.evaluate(() => window.labels.get('浏览组件'))));
  await p.waitForURL(/#\/components$/);
  await painted(p, '搜索组件名称…');
});

test('Kinyo 2D deep links work on touch in English without initializing WebGL', async (t) => {
  const p = await open(t, 'docs', 390, 844, true);
  await p.touchscreen.tap(354, 32);
  await tapLabel(p, 'Kinyo 2D');
  await p.waitForURL(/#\/2d$/);
  await painted(p, '交互式界面');
  await p.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    window.webglRequests = 0;
    HTMLCanvasElement.prototype.getContext = function (name, ...args) {
      if (name.startsWith('webgl')) window.webglRequests++;
      return get.call(this, name, ...args);
    };
  });
  const link = new URL(url);
  link.searchParams.set('lang', 'en');
  link.hash = '/2d';
  await p.goto(link.href);
  await painted(p, 'in TypeScript');
  await painted(p, 'Twist');
  await settle(p);
  const [x, y] = await p.evaluate(() => window.labels.get('01 / 03'));
  assert.ok(y > 0 && y < p.viewportSize().height);
  await p.touchscreen.tap(x + 0.8 * (p.viewportSize().width - 40) - 14, y);
  await painted(p, 'Wave');
  assert.equal(await p.evaluate(() => window.webglRequests), 0);
  await tapLabel(p, 'Try tutorial');
  await p.waitForURL(/#\/docs\/start$/);
});

test('Homepage buttons cancel a cross-target press and accept Tab, Shift+Tab and Space', async (t) => {
  const p = await open(t);
  const [guide, controls] = await p.evaluate(() =>
    ['互动教程', '浏览组件'].map((label) => window.labels.get(label))
  );
  const original = p.url();
  await p.mouse.move(...guide);
  await p.mouse.down();
  await p.mouse.move(...controls);
  await p.mouse.up();
  await settle(p);
  assert.equal(p.url(), original);
  // Start a fresh keyboard focus traversal from the document.
  await p.reload();
  await settle(p);
  await p.keyboard.press('Tab');
  await p.keyboard.press('Tab');
  await p.keyboard.press('Shift+Tab');
  await p.keyboard.press('Space');
  await p.waitForURL(/#\/docs\/start$/);
  assert.ok(!(await p.evaluate(() => window.painted.includes('粒子场'))));
});

test('Web buttons commit one Space on release and cancel on focus loss', async (t) => {
  const p = await openSampler(t);
  await p.mouse.move(230, 390);
  assert.equal(await p.locator('#site').evaluate((c) => c.style.cursor), 'text');
  await p.mouse.move(260, 586);
  assert.equal(await p.locator('#site').evaluate((c) => c.style.cursor), 'pointer');
  await click(p, 260, 586);
  await painted(p, '已点击 1 次');
  await p.keyboard.down('Space');
  await p.keyboard.down('Space');
  await settle(p);
  assert.ok(!(await p.evaluate(() => window.painted.includes('已点击 2 次'))));
  await p.keyboard.up('Space');
  await painted(p, '已点击 2 次');
  await p.keyboard.down('Space');
  await p.keyboard.press('Tab');
  await p.keyboard.up('Space');
  await settle(p);
  assert.ok(!(await p.evaluate(() => window.painted.some((s) => s === '已点击 3 次' || s === '粒子场'))));
});

test('Only the Kinyo wordmark uses the italic serif face in both languages', async (t) => {
  const p = await open(t);
  await p.addInitScript(() => {
    window.faces = {};
    const fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      if (this.canvas.id === 'site') {
        if (!window.faces[text] || /Georgia/i.test(this.font)) window.faces[text] = this.font;
        if (text === 'Kinyo') window.markTop ??= this.getTransform().f;
        if (text === '互动教程' || text === 'Start building') window.actionCenter ??= args[1];
      }
      return fill.call(this, text, ...args);
    };
  });
  for (const [lang, title, summary, section, catalog] of [
    ['zh', '现代组件式 WebGL 框架', '用同一套组件模型，构建 Canvas 界面与 3D 场景。', '组件交互', '组件库'],
    ['en', 'A component-based WebGL framework', 'One component model for Canvas UI and 3D scenes.', 'Try the controls', 'Components'],
  ]) {
    const home = new URL(url);
    home.searchParams.set('lang', lang);
    home.hash = '/';
    await p.goto(home.href);
    await painted(p, title);
    assert.equal(await p.title(), 'Kinyo · ' + title);
    await painted(p, summary);
    const description = await p.locator('meta[name="description"]').getAttribute('content');
    assert.match(description, /WebGL/);
    assert.match(description, /Canvas.*3D (场景|scenes)/);
    await readGuide(p, section);
    const { faces, markTop, actionCenter } = await p.evaluate(() => ({
      faces: window.faces,
      markTop: window.markTop,
      actionCenter: window.actionCenter,
    }));
    // Centre the entire group in the first viewport, including translated lines.
    const above = markTop;
    const below = p.viewportSize().height - actionCenter - 25.5;
    assert.ok(above > 80 && Math.abs(above - below) < 2, JSON.stringify({ lang, above, below }));
    assert.match(faces.Kinyo, /italic.*Georgia/i);
    for (const name of [title, section]) assert.match(faces[name], /sans-serif$/i);
    assert.deepEqual(Object.keys(faces).filter((s) => /Georgia/i.test(faces[s])), ['Kinyo']);
    await p.evaluate(() => { window.faces = {}; });
    await route(p, 'components');
    const nav = await p.evaluate(() => window.faces);
    assert.match(nav.Kinyo, /italic.*Georgia/i);
    assert.match(nav[catalog], /sans-serif$/i);
  }
});

test('The WebGL headline fits the mobile content column in both languages', async (t) => {
  const p = await open(t, '', 320, 640, true);
  await p.addInitScript(() => {
    const fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, ...args) {
      if (this.canvas.id === 'site' && /WebGL.*(框架|framework)/.test(text)) {
        window.headlineBounds = { left: x, right: x + this.measureText(text).width };
      }
      if (this.canvas.id === 'site' && /Canvas.*3D (场景|scenes)/.test(text)) {
        window.summaryBounds = { left: x, right: x + this.measureText(text).width };
      }
      return fill.call(this, text, x, ...args);
    };
  });
  for (const lang of ['zh', 'en']) {
    const home = new URL(url);
    home.searchParams.set('lang', lang);
    await p.goto(home.href);
    await p.waitForFunction(() => window.headlineBounds && window.summaryBounds);
    const bounds = await p.evaluate(() => [window.headlineBounds, window.summaryBounds]);
    for (const { left, right } of bounds) {
      assert.ok(left > 0 && right <= p.viewportSize().width - left, JSON.stringify({ lang, left, right }));
    }
  }
});

test('the gallery releases a drawer on navigation and invokes the public message API', async (t) => {
  const p = await open(t, 'components/Drawer');
  await click(p, 680, 363);
  await p.waitForSelector('canvas[role=dialog]');
  await route(p, 'components/Message');
  assert.equal(await p.locator('canvas[role=dialog]').count(), 0);
  await click(p, 680, 363);
  const notice = p.locator('canvas[role=status]');
  assert.equal(await notice.getAttribute('aria-label'), '更改已保存');
  await notice.click();
  assert.equal(await notice.count(), 0);
  await route(p, 'components/Container');
  await click(p, 680, 363);
  await painted(p, '已点击子组件');
});
test('each live component page renders its preview and code', async (t) => {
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
  assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('motmot-profile'))), {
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
  await click(p, ...(await p.evaluate(() => window.labels.get('组件库'))));
  assert.ok(p.url().endsWith('/components/Dialog'));
  assert.equal(await p.locator('canvas').count(), 1);
  await click(p, 680, 363);
  await p.keyboard.press('Enter');
  await painted(p, '已确认');
  await click(p, 680, 363);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('canvas').count(), 1);
});
test('The full 100,000-row table scrolls by pixels and sorts beyond the viewport', async (t) => {
  const p = await open(t, 'examples');
  await click(p, 230, 245);
  await painted(p, '1–17 / 100,000');
  await painted(p, '绘制 17 行');
  const offset = () => p.evaluate(() => scrollY);
  const bottom = await p.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  assert.equal(bottom, 4000000 - 659);
  const fixedHeader = () => p.screenshot({ clip: { x: 90, y: 199, width: 1180, height: 42 } });
  const before = await fixedHeader();
  await p.mouse.move(210, 397);
  await p.mouse.wheel(0, 23);
  await painted(p, '1–18 / 100,000');
  await painted(p, '绘制 18 行');
  await p.mouse.wheel(0, 40);
  await painted(p, '2–19 / 100,000');
  assert.equal(await offset(), 63);
  assert.ok(before.equals(await fixedHeader()));
  await p.mouse.move(845, 165);
  await p.mouse.down();
  await p.mouse.move(1028, 165, { steps: 5 });
  await settle(p);
  assert.ok(Math.abs(await offset() - bottom / 2) < 20000);
  await p.mouse.move(1214, 165);
  await p.mouse.up();
  await settle(p);
  await painted(p, '99,984–100,000 / 100,000');
  assert.equal(await offset(), bottom);
  await click(p, 170, 881);
  await painted(p, '商品编号 100000 · 降噪耳机');
  await click(p, 125, 219);
  assert.equal(await offset(), 0);
  await click(p, 125, 219);
  await p.evaluate(() => { window.painted = []; });
  await click(p, 170, 260);
  await painted(p, '商品编号 100000 · 降噪耳机');
  await click(p, 125, 219);
  await click(p, 1247, 165);
  await settle(p);
  assert.equal(await offset(), bottom);
  await click(p, 810, 165);
  await settle(p);
  assert.equal(await offset(), 0);
  await click(p, 322, 115);
  await painted(p, '图层数量');
  await click(p, 1160, 485);
  await settle(p);
  assert.ok(await p.evaluate(() => window.painted.some((v) => Number(v) >= 49 && Number(v) <= 62)));
});

test('Mobile inventory supports native touch scrolling, direct seeking and the final row', async (t) => {
  const p = await open(t, 'examples/table', 375, 812, true);
  const session = await p.context().newCDPSession(p);
  const touch = (type, x, y) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });
  await touch('touchStart', 150, 680);
  for (let y = 643; y > 350; y -= 37) await touch('touchMove', 150, y);
  await touch('touchEnd');
  await p.waitForFunction(() => scrollY > 100);
  await touch('touchStart', 90, 188);
  await touch('touchMove', 306, 188);
  await touch('touchEnd');
  await painted(p, '99,987–100,000 / 100,000');
  await painted(p, '绘制 14 行');
  await painted(p, '100000');
  await p.touchscreen.tap(132, 789);
  await painted(p, '商品编号 100000 · 降噪耳机');
  await p.touchscreen.tap(43, 188);
  await p.waitForFunction(() => scrollY === 0);
  assert.equal(await p.locator('canvas').count(), 1);
});
test('touch navigation and responsive form on a narrow screen', async (t) => {
  const p = await open(t, 'home', 375, 820, true);
  await p.touchscreen.tap(340, 31);
  await tapLabel(p, '组件库');
  // The homepage can already have painted the input just below the viewport.
  await p.waitForURL(/#\/components$/);
  await painted(p, '搜索组件名称…');
  await tapLabel(p, '表单');
  await p.waitForURL(/#\/components\/forms$/);
  await settle(p);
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
    const p = await openSampler(t, true);
    if (name === 'input-hover') await p.mouse.move(...point);
    else if (point) await click(p, ...point);
    await settle(p);
    const actual = await p.screenshot({ clip: { x, y, width, height } });
    // Chromium's composited drop-shadow rounds 665 edge pixels one level
    // differently on Linux x64. Keep exact RGBA matching on both platforms.
    const reference =
      name === 'select-open' && process.platform === 'linux' && process.arch === 'x64'
        ? 'select-open-linux-x64'
        : name;
    rmSync(new URL('results/' + reference + '/', visualRoot), { recursive: true, force: true });
    compare(reference, actual, process.argv.includes('--update-images'), visualRoot);
  });
}

test('English URLs, language switch, code samples and localized popups', async (t) => {
  const p = await open(t, 'components/Dialog');
  await p.mouse.click(1079, 39);
  await p.waitForURL(/lang=en#\/components\/Dialog/);
  await painted(p, 'Open dialog');
  assert.equal(await p.locator('html').getAttribute('lang'), 'en');
  await click(p, 680, 363);
  await painted(p, 'Cancel');
  await p.keyboard.press('Escape');
  await route(p, 'components/DatePicker');
  await click(p, 680, 363);
  await painted(p, 'Mo');
  await p.keyboard.press('Escape');
  for (const d of demos) {
    await route(p, 'components/' + d.key);
    await painted(p, 'Copy');
    const han = await p.evaluate(() => window.painted.filter((s) => /[\u4e00-\u9fff]/.test(s)));
    assert.deepEqual(
      han.filter((s) => s !== '中文'),
      [],
      d.key
    );
  }
  await route(p, 'docs/blocks');
  await painted(p, 'Does moving mean repainting?');
  await painted(p, 'Build it yourself');
  await readGuide(p, 'Codex Skill');
  await p.mouse.click(1079, 39);
  await p.waitForURL(/lang=zh#\/docs\/blocks/);
  await painted(p, '移动积木，需要重画吗？');
});

test('deep links open each example and the locale override survives navigation', async (t) => {
  const p = await open(t, 'examples/table');
  await painted(p, '绘制 17 行');
  await p.goto(url + '?lang=en#/examples/studio');
  await painted(p, 'Layers');
  await route(p, 'examples/table');
  await painted(p, '17 painted');
  await route(p, 'examples/profile');
  await painted(p, 'Save on this device');
});

test('Space transforms the full frame and restores the same pixels without losing edits', async (t) => {
  const p = await open(t, 'components/forms');
  const image = () => p.evaluate(() => document.querySelector('canvas').toDataURL());
  const before = await image();
  await p.keyboard.down('Space');
  await painted(p, '粒子场');
  assert.notEqual(await image(), before);
  assert.equal(await p.locator('canvas').count(), 1);
  await p.keyboard.up('Space');
  await settle(p);
  assert.equal(await image(), before);
  await click(p, 245, 391);
  await p.keyboard.type('a b');
  assert.equal(await p.locator('textarea').inputValue(), 'a b');
  await p.keyboard.press('Escape');
  await p.keyboard.down('Space');
  await settle(p);
  await p.keyboard.up('Space');
  await settle(p);
  await click(p, 225, 391);
  assert.equal(await p.locator('textarea').inputValue(), 'a b');
});

test('Lens samples the actual composite, bounds report the input size and the dock consumes clicks', async (t) => {
  const p = await openSampler(t);
  const color = await p.evaluate(() => {
    const rgba = document.querySelector('canvas').getContext('2d').getImageData(260, 586, 1, 1).data;
    return (
      '#' +
      Array.from(rgba.slice(0, 3), (v) => v.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()
    );
  });
  await click(p, 285, 39);
  await painted(p, '粒子场');
  await click(p, 655, 849);
  await painted(p, '移动查看像素  ·  轻点切换倍率');
  await p.mouse.move(260, 586);
  await p.waitForFunction((hex) => window.painted.some((s) => s.includes('4×  ' + hex)), color);
  await click(p, 260, 586);
  await p.waitForFunction((hex) => window.painted.some((s) => s.includes('10×  ' + hex)), color);
  await p.keyboard.press('3');
  await p.mouse.move(185, 382);
  await painted(p, 'Input  ·  284 × 44');
  await click(p, 185, 382);
  assert.equal(await p.locator('textarea').count(), 0);
  await click(p, 865, 849);
  await click(p, 185, 382);
  assert.equal(await p.locator('textarea').count(), 1);
  assert.ok(!(await p.evaluate(() => window.painted.includes('已点击 1 次'))));
});

test('Canvas Lab supports deep links, mobile taps, English controls and exit', async (t) => {
  const p = await open(t, 'home', 375, 812, true);
  await p.goto(url + '?lang=en&lab=lens#/home');
  await painted(p, 'Move to inspect  ·  Tap to zoom');
  await p.touchscreen.tap(188, 388);
  await p.waitForFunction(() => window.painted.some((s) => s.startsWith('10×')));
  await p.touchscreen.tap(61, 769);
  await p.waitForFunction(() => window.painted.some((s) => s.includes('Drag to stir')));
  await p.touchscreen.tap(334, 769);
  await settle(p);
  assert.ok(!p.url().includes('lab='));
  await p.touchscreen.tap(340, 31);
  await painted(p, 'GitHub ↗');
});

// Record transfers at the browser boundary, independently of the site's renderer status.
function watchWorkers() {
  window.framesDrawn = {};
  window.workerPeak = 0;
  window.Worker = class extends Worker {
    constructor(url, options) {
      super(url, options);
      this.pending = 0;
      this.kind = options.name;
      this.addEventListener('message', ({ data }) => {
        if (data.event !== 'frame') return;
        this.pending--;
        const { bitmap } = data.data;
        if (bitmap instanceof ImageBitmap)
          window.framesDrawn[this.kind] = {
            width: bitmap.width,
            height: bitmap.height,
            time: this.time,
            form: this.form,
          };
      });
    }
    postMessage(message, transfers) {
      if (message.event === 'render') {
        window.workerPeak = Math.max(window.workerPeak, ++this.pending);
        this.time = message.data.time;
        this.form = message.data.form;
      }
      return super.postMessage(message, transfers);
    }
  };
}

test('Offscreen sculpture matches local pixels, responds to input and releases its worker', async (t) => {
  const p = await open(t, 'docs');
  await p.addInitScript(watchWorkers);
  await p.goto(url + '?lang=zh#/home');
  const { clip, y, next } = await revealSculpture(p);
  await p.waitForFunction(() => window.framesDrawn['motmot-sculpture']?.form === 0);
  await settle(p);
  const first = await p.screenshot({ clip });
  await click(p, next, y);
  await p.waitForFunction(() => window.framesDrawn['motmot-sculpture']?.form === 1);
  await settle(p);
  assert.ok(!first.equals(await p.screenshot({ clip })));
  await p.setViewportSize({ width: 1100, height: 800 });
  await p.waitForFunction(() => window.framesDrawn['motmot-sculpture'].width < 500);
  await route(p, 'docs');
  await p.waitForFunction(() => !document.querySelector('#site').dataset.workers);
  await route(p, 'examples/studio');
  await p.waitForFunction(() => document.querySelector('#site').dataset.workers === 'sculpture');
  assert.equal(await p.evaluate(() => window.workerPeak), 1);
  await p.setViewportSize({ width: 1360, height: 900 });
  await p.goto(url + '?lang=zh&worker=0#/home');
  await revealSculpture(p);
  assert.equal(p.workers().length, 0);
  assert.ok(first.equals(await p.screenshot({ clip })));
});

test('Worker guide switches renderers in place while keeping the paused stack unchanged', async (t) => {
  const p = await open(t, 'docs/worker');
  await painted(p, 'Worker 渲染中');
  const stack = () => p.screenshot({ clip: { x: 580, y: 361, width: 435, height: 265 } });
  const before = await stack();
  const change = async (label) => {
    const [x, y] = await p.evaluate((label) => window.labels.get(label), label);
    await click(p, x, y);
  };
  await change('切到主线程');
  await painted(p, '主线程渲染');
  assert.ok(before.equals(await stack()));
  assert.equal(p.workers().length, 0);
  await change('启用 Worker');
  await p.waitForFunction(() => document.querySelector('#site').dataset.workers === 'sculpture');
  await settle(p);
  assert.ok(before.equals(await stack()));
  assert.equal(p.workers().length, 1);
});

test('Canvas Lab renders full-resolution particles off thread and discards them on exit', async (t) => {
  const p = await browser.newPage({
    viewport: { width: 390, height: 740 },
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
  });
  t.after(() => p.close());
  await p.addInitScript(watchWorkers);
  await p.goto(url + '?lang=en#/docs');
  await settle(p);
  const before = await p.screenshot();
  await p.keyboard.down('Space');
  await p.waitForFunction(() => window.framesDrawn['motmot-particles']?.width === 780);
  await settle(p);
  assert.equal(await p.evaluate(() => window.framesDrawn['motmot-particles'].height), 1480);
  const field = await p.screenshot();
  await p.mouse.move(113, 342);
  await p.mouse.down();
  await p.mouse.move(207, 365, { steps: 8 });
  await p.mouse.up();
  await settle(p);
  assert.ok(!field.equals(await p.screenshot()));
  await p.keyboard.up('Space');
  await settle(p);
  assert.equal(await p.evaluate(() => window.workerPeak), 1);
  assert.equal(p.workers().length, 0);
  assert.ok(before.equals(await p.screenshot()));
});

test('Worker startup failure falls back without losing the visible canvas', async (t) => {
  const p = await open(t, 'docs');
  await p.addInitScript(() => {
    window.Worker = class {
      constructor() {
        throw new Error('Worker unavailable');
      }
    };
  });
  await p.goto(url + '?lang=zh#/home');
  const { clip, next, y } = await revealSculpture(p);
  assert.ok((await ink(p, clip.x, clip.y, clip.width, clip.height)).blue > 28000);
  await click(p, next, y);
  await painted(p, '波浪');
  await p.keyboard.down('Space');
  await p.waitForFunction(() => window.painted.some((s) => s.includes('个粒子')));
  await p.keyboard.up('Space');
  await openTutorial(p);
});

// Advance the animation clock without sleeping. Chromium still schedules real
// paints so these assertions exercise the published canvas, including its pixels.
async function firstVisit(t, width = 1360, height = 900, source = url, deviceScaleFactor = 1) {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor,
    locale: 'zh-CN',
    isMobile: width < 600,
    hasTouch: width < 600,
    reducedMotion: 'no-preference',
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.addInitScript(watchWorkers);
  await page.addInitScript(watchLabels);
  await page.addInitScript(() => {
    window.elapsed = 0;
    Object.defineProperty(performance, 'now', { value: () => 100 + window.elapsed });
  });
  await page.goto(source);
  await settle(page);
  return page;
}
async function advance(p, ms) {
  await p.evaluate((value) => {
    window.elapsed = value;
  }, ms);
  await settle(p);
}
async function ink(p, x, y, w, h) {
  return p.evaluate(
    ([x, y, w, h]) => {
      const ctx = document.querySelector('canvas').getContext('2d');
      const px = ctx.getImageData(x, y, w, h).data;
      let white = 0,
        blue = 0,
        blueRun = 0,
        longestBlueRun = 0,
        orange = 0,
        black = 0;
      for (let i = 0; i < px.length; i += 4) {
        if (i % (4 * w) === 0 || px[i + 3] < 240) blueRun = 0;
        if (px[i + 3] < 240) continue;
        if (px[i] > 238 && px[i + 1] > 238 && px[i + 2] > 238) white++;
        if (px[i + 2] - px[i] > 90 && px[i + 2] - px[i + 1] > 65) {
          blue++;
          longestBlueRun = Math.max(longestBlueRun, ++blueRun);
        } else blueRun = 0;
        if (px[i] > 180 && px[i + 1] < 165 && px[i + 2] < 115) orange++;
        if (px[i] < 80 && px[i + 1] < 80 && px[i + 2] < 80) black++;
      }
      return { white, blue, longestBlueRun, orange, black };
    },
    [x, y, w, h]
  );
}

// Read only the opening pixels below the live navigation. Long strokes or
// particles concentrated in a horizontal ribbon would fail these checks.
async function assertParticleEntrance(p) {
  const { width, height } = p.viewportSize();
  const top = width < 600 ? 66 : 80;
  const step = Math.floor((height - top) / 3);
  const bands = [];
  for (let i = 0; i < 3; i++) bands.push(await ink(p, 0, top + i * step, width, step));
  const blue = bands.reduce((total, band) => total + band.blue, 0);
  const stats = JSON.stringify(bands);
  assert.ok(blue > (width < 600 ? 1500 : 5000), stats);
  assert.ok(bands.every((band) => band.blue > blue * 0.1 && band.longestBlueRun < 48), stats);
  // Dark ink should already be in flight, with the wordmark still scattered.
  assert.ok(bands.reduce((total, band) => total + band.black, 0) > 50, stats);
  const title = width < 600 ? await ink(p, 20, 98, 335, 112) : await readWordmark(p);
  assert.ok(title.black < 1500, JSON.stringify(title));
}

// Isolate the fitted Latin wordmark. Its ink bounds are fixed even when the
// browser substitutes fonts for the localized copy below it.
const wordmark = { x: 84, y: 256, width: 480, height: 166 };
const readWordmark = (p) => ink(p, wordmark.x, wordmark.y, wordmark.width, wordmark.height);
function assertWordmark({ black, white }) {
  assert.ok(black > 9000 && white > 16000, JSON.stringify({ black, white }));
}

// Compare the pixels the user sees with the live UI after the handoff. A
// global crossfade tints every unoccupied pixel on the cobalt poster at once.
async function assertParticleAssembly(p, worker) {
  const capture = async (ms) => {
    await advance(p, ms);
    if (worker && ms < 1680) {
      await p.waitForFunction((time) => window.framesDrawn['motmot-entrance']?.time === time, ms);
      await settle(p);
    }
    return p.evaluateHandle(() => {
      const c = document.querySelector('#site').getContext('2d');
      return new Uint32Array(c.getImageData(0, 80, innerWidth, innerHeight - 80).data.buffer);
    });
  };
  const early = await capture(680);
  const middle = await capture(920);
  assert.ok((await readWordmark(p)).black > 6000);
  const assembled = await capture(1620);
  const live = await capture(1800);
  const stats = await p.evaluate(([early, middle, assembled, live]) => {
    // Sample flat areas of the left and right panels just below navigation.
    const paper = live[0],
      cobalt = live[720];
    const palette = new Set(live);
    let arrived = 0,
      empty = 0,
      detail = 0,
      foreign = 0,
      mismatch = 0;
    for (let i = 0; i < live.length; i++) {
      if (assembled[i] !== live[i]) mismatch++;
      if (!palette.has(early[i]) || !palette.has(middle[i])) foreign++;
      if (live[i] === paper) continue;
      if (live[i] === cobalt) {
        if (middle[i] === cobalt) arrived++;
        if (middle[i] === paper) empty++;
      } else if (early[i] === paper && middle[i] === live[i]) detail++;
    }
    return { arrived, empty, detail, foreign, mismatch };
  }, [early, middle, assembled, live]);
  await Promise.all([early, middle, assembled, live].map((sample) => sample.dispose()));
  assert.ok(stats.arrived > 5000 && stats.empty > 5000 && stats.detail > 5000, JSON.stringify(stats));
  assert.equal(stats.foreign, 0, 'Every pixel in flight should retain a color from the actual UI');
  assert.equal(stats.mismatch, 0, 'The assembled frame must already equal the live UI before handoff');
}

test('First paint assembles the title and computer, then only the sculpture tilts under the pointer', async (t) => {
  const p = await firstVisit(t);
  const header = await ink(p, 88, 14, 50, 45);
  await p.waitForFunction(() => window.framesDrawn['motmot-entrance']?.time === 0);
  await settle(p);
  assert.ok(header.black > 250, JSON.stringify(header));
  await assertParticleEntrance(p);
  await assertParticleAssembly(p, true);
  const final = await readWordmark(p);
  assertWordmark(final);
  const computer = await ink(p, 627, 82, 733, 818);
  assert.ok(computer.white > 30000 && computer.black > 4000 && computer.blue > 175000, JSON.stringify(computer));
  const heading = () => p.screenshot({ clip: wordmark });
  const still = await heading();
  const hit = await p.evaluate(({ x, y, width, height }) => {
    const pixels = document.querySelector('#site').getContext('2d').getImageData(x, y, width, height).data;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 2] < 40 && pixels[i + 3] === 255)
        return [x + ((i / 4) % width), y + Math.floor(i / 4 / width)];
    }
  }, wordmark);
  assert.ok(hit);
  await p.mouse.move(...hit);
  await settle(p);
  assert.ok(still.equals(await heading()));
  await p.mouse.move(535, 213, { steps: 10 });
  assert.ok(still.equals(await heading()));
  await advance(p, 2500);
  assert.deepEqual(await readWordmark(p), final);
  // Pause the turntable. Any subsequent displacement now comes from pointer tilt.
  const { clip, pause, y } = await revealSculpture(p);
  await p.waitForFunction(() => window.framesDrawn['motmot-sculpture']?.form === 0);
  await click(p, pause, y);
  await advance(p, 2750); // The scrolling guard delays pointer tilt for 120 ms.
  const stack = await ink(p, clip.x, clip.y, 270, clip.height);
  assert.ok(stack.blue > 10000);
  await p.mouse.move(clip.x + clip.width - 60, clip.y + clip.height / 2);
  await p.waitForFunction(({ before, clip }) => {
    const ctx = document.querySelector('#site').getContext('2d');
    const bytes = ctx.getImageData(clip.x, clip.y, 270, clip.height).data;
    let n = 0;
    for (let i = 0; i < bytes.length; i += 4)
      if (bytes[i + 2] - bytes[i] > 90 && bytes[i + 2] - bytes[i + 1] > 65) n++;
    return Math.abs(n - before) > 100;
  }, { before: stack.blue, clip });
});
test('Without a worker the opening particles still appear and settle into the page', async (t) => {
  const local = new URL(url);
  local.searchParams.set('worker', '0');
  const p = await firstVisit(t, 1360, 900, local.href);
  assert.equal(p.workers().length, 0);
  await assertParticleEntrance(p);
  await assertParticleAssembly(p, false);
  assertWordmark(await readWordmark(p));
});
test('Particle assembly matches the live touch page down to the last device pixel', async (t) => {
  const p = await firstVisit(t, 375, 812, url, 1.25);
  await advance(p, 1620);
  await p.waitForFunction(() => window.framesDrawn['motmot-entrance']?.time === 1620);
  await settle(p);
  const assembled = await p.screenshot();
  await advance(p, 1800);
  await p.waitForFunction(() => !document.querySelector('#site').dataset.workers?.includes('entrance'));
  assert.ok(assembled.equals(await p.screenshot()));
});
test('Portrait entrance can be interrupted with the first tap or keystroke', async (t) => {
  const p = await firstVisit(t, 375, 812);
  await p.waitForFunction(() => window.framesDrawn['motmot-entrance']?.time === 0);
  await settle(p);
  await assertParticleEntrance(p);
  await p.touchscreen.tap(339, 32);
  await settle(p);
  await tapLabel(p, '组件库');
  await p.waitForURL(/#\/components$/);
  await p.goto(url + '?lang=zh');
  await p.waitForFunction(() => window.framesDrawn['motmot-entrance']?.time === 0);
  await settle(p);
  await assertParticleEntrance(p);
  await p.keyboard.press('Escape');
  await settle(p);
  assert.ok((await ink(p, 20, 98, 335, 112)).black > 4500);
});

test('Reduced motion keeps the first frame and heading static', async (t) => {
  const p = await open(t, 'home');
  const title = await readWordmark(p);
  assertWordmark(title);
  await p.mouse.move(220, 285);
  await settle(p);
  assert.deepEqual(await readWordmark(p), title);
});

const motionRoute = 'components/canvas';
async function holdClock(p) {
  await p.evaluate(() => {
    window.time = 1000;
    performance.now = () => window.time;
  });
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await settle(p);
  return async (ms) => {
    await p.evaluate((delta) => (window.time += delta), ms);
    await settle(p);
  };
}
// Read the geometry actually drawn on the site canvas, without inspecting the
// animation state. The logo keeps the pointer outside all seven link hit areas.
async function watchNavigation(p) {
  await p.evaluate(() => {
    const ctx = document.querySelector('#site').getContext('2d');
    const roundRect = ctx.roundRect;
    const nav = (window.nav = {});
    ctx.roundRect = function (x, y, w, h, r) {
      const cx = x + w / 2;
      if (Math.abs(y + h / 2 - 39) < 0.5) {
        if (Math.abs(cx - innerWidth / 2) < 1 && h >= 47 && w > 400) nav.bar = { x, y, w, h, r };
        if (cx > 385 && cx < 970 && h === 36) nav.active = { x, y, cx, r };
      }
      return roundRect.call(this, x, y, w, h, r);
    };
  });
  await p.mouse.move(104, 39);
  await settle(p);
  return async (scroll) => {
    if (scroll !== undefined) {
      await p.evaluate((y) => scrollTo(0, y), scroll);
      await settle(p);
    }
    return p.evaluate(() => window.nav);
  };
}
test('Navigation expands on scroll and reverses from its current shape and selection', async (t) => {
  const p = await open(t);
  const read = await watchNavigation(p);
  const tick = await holdClock(p);
  const start = await read();
  assert.ok(Math.abs(start.bar.w - 542) <= 1 && Math.abs(start.bar.h - 48) <= 1);
  assert.equal(start.active.r, 18);
  for (const axis of ['x', 'y']) {
    // At the left end the outer and inner arcs must share the same centre.
    const drift = start.active[axis] + start.active.r - start.bar[axis] - start.bar.r;
    assert.ok(Math.abs(drift) <= 0.5, JSON.stringify(start));
  }
  await read(60);
  await tick(115);
  const mid = await read();
  assert.ok(mid.bar.w > start.bar.w && mid.bar.w < 1360 && mid.bar.h > start.bar.h && mid.bar.h < 78);
  assert.ok(mid.bar.r > 0 && mid.bar.r < start.bar.r);
  assert.ok(mid.active.r > 9 && mid.active.r < 18);
  assert.deepEqual(await read(0), mid);
  await tick(550);
  assert.deepEqual(await read(), start);

  await route(p, '2d');
  await tick(105);
  const moving = await read();
  const target = await p.evaluate(() => window.labels.get('Kinyo 2D')[0]);
  assert.ok(moving.active.cx > start.active.cx && moving.active.cx < target, JSON.stringify(moving));
  await route(p, 'home');
  assert.deepEqual(await read(), moving);
  await tick(550);
  assert.deepEqual(await read(), start);
  await p.evaluate(() => (window.painted = []));
  await tick(100);
  assert.equal(await p.evaluate(() => window.painted.length), 0);
});
test('Reduced motion snaps the navigation bar and the active link to their destinations', async (t) => {
  const p = await open(t);
  const read = await watchNavigation(p);
  const start = await read();
  const full = await read(60);
  assert.ok(Math.abs(full.bar.w - 1360) <= 1 && Math.abs(full.bar.h - 78) <= 1);
  assert.equal(full.active.r, 9);
  assert.deepEqual(await read(0), start);
  await route(p, '2d');
  const selected = await read();
  assert.deepEqual(selected.bar, full.bar);
  assert.equal(selected.active.cx, await p.evaluate(() => window.labels.get('Kinyo 2D')[0]));
});
test('NavigationBar demo expands on click, wraps with arrow keys and accepts another click', async (t) => {
  const p = await open(t, 'docs');
  await p.evaluate(() => {
    const demo = (window.navDemo = {});
    const preview = (c) => c.width === 300 && c.height === 68;
    const site = document.querySelector('#site').getContext('2d');
    const copy = site.drawImage;
    site.drawImage = function (source, ...args) {
      if (preview(source)) [demo.x, demo.y] = args;
      return copy.call(this, source, ...args);
    };
    // Observe the nested control, not the site's own five-link header.
    for (const { prototype } of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
      const box = prototype.roundRect;
      prototype.roundRect = function (x, y, w, h, r) {
        if (preview(this.canvas)) {
          if (h >= 48) demo.width = w;
          if (h === 36) demo.center = x + w / 2;
        }
        return box.call(this, x, y, w, h, r);
      };
    }
  });
  await route(p, 'components/NavigationBar');
  const tick = await holdClock(p);
  const read = () => p.evaluate(() => window.navDemo);
  const start = await read();
  assert.equal(start.width, 219);
  assert.equal(start.center, 80.5);
  await click(p, start.x + 147, start.y + 34);
  await tick(85);
  const mid = await read();
  assert.ok(mid.width > 219 && mid.width < 300 && mid.center > start.center && mid.center < 147);
  await tick(500);
  const docs = await read();
  assert.ok(docs.width === 300 && Math.abs(docs.center - 147) < 0.01);
  for (const [key, center] of [
    ['ArrowRight', 216.5],
    ['ArrowRight', 80.5],
    ['ArrowLeft', 216.5],
    ['Home', 80.5],
  ]) {
    await p.keyboard.press(key);
    await settle(p);
    await tick(500);
    const current = await read();
    assert.equal(current.width, center === start.center ? 219 : 300);
    assert.ok(Math.abs(current.center - center) < 0.01, JSON.stringify(current));
  }
  await click(p, start.x + 147, start.y + 34);
  await tick(500);
  assert.deepEqual(await read(), docs);
  assert.ok(p.url().endsWith('#/components/NavigationBar'));
});
async function tabRange(p) {
  return p.evaluate(() => {
    const pixels = document.querySelector('canvas').getContext('2d').getImageData(935, 637, 288, 1).data;
    const xs = [];
    for (let i = 0; i < 288; i++) if (pixels[4 * i + 2] > 160 && pixels[4 * i + 1] < 120) xs.push(i);
    return [xs[0], xs[xs.length - 1]];
  });
}
test('MagneticTabs stretches mid-flight, reverses continuously and stops painting', async (t) => {
  const p = await open(t, motionRoute, 1360, 900, false, true);
  const advance = await holdClock(p);
  const start = await tabRange(p);
  assert.ok(start[0] < 12 && start[1] < 96);
  await click(p, 1172, 652);
  await advance(85);
  const mid = await tabRange(p);
  assert.ok(mid[0] > start[0] && mid[1] - mid[0] > 128, JSON.stringify(mid));
  const actual = await p.screenshot({ clip: { x: 925, y: 618, width: 308, height: 62 } });
  rmSync(new URL('results/magnetic-midpoint/', visualRoot), { recursive: true, force: true });
  compare('magnetic-midpoint', actual, process.argv.includes('--update-images'), visualRoot);
  await click(p, 980, 650);
  assert.deepEqual(await tabRange(p), mid);
  await advance(900);
  assert.deepEqual(await tabRange(p), start);
  await p.evaluate(() => (window.painted = []));
  await advance(100);
  assert.equal(await p.evaluate(() => window.painted.length), 0);
});
test('Reduced motion snaps immediately and each canvas control responds to the keyboard', async (t) => {
  const p = await open(t, motionRoute);
  await painted(p, '引力场');
  await click(p, 1174, 650);
  assert.ok((await tabRange(p))[0] > 190);
  await p.keyboard.press('ArrowLeft');
  await settle(p);
  assert.ok(Math.abs((await tabRange(p))[0] - 102) < 6);
  for (const [x, y, key, text] of [
    [282, 401, 'End', '100%'],
    [680, 365, 'ArrowRight', '51'],
    [1090, 397, 'Home', '0.00  0.00'],
    [225, 646, 'End', '360°'],
    [680, 649, 'Home', '0%'],
  ]) {
    await click(p, x, y);
    await p.evaluate(() => (window.painted = []));
    await p.keyboard.press(key);
    await painted(p, text);
  }
  await click(p, 1127, 38);
  await click(p, 940, 321);
  await painted(p, '返回组件库');
  assert.ok(p.url().endsWith('/components/FieldPad'));
  await click(p, 144, 125);
  await painted(p, '引力场');
  assert.ok(p.url().endsWith(motionRoute));
});
test('Touch captures a waveform drag beyond its bounds and releases page scrolling', async (t) => {
  const p = await open(t, motionRoute, 375, 760, true);
  const cdp = await p.context().newCDPSession(p);
  const touch = (type, x) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x == null ? [] : [{ x, y: 477, id: 1 }] });
  await touch('touchStart', 80);
  await touch('touchMove', 355);
  await touch('touchEnd');
  await painted(p, '100%');
  assert.equal(await p.evaluate(() => scrollY), 0);
  await touch('touchStart', 12);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 12, y: 207, id: 1 }] });
  await touch('touchEnd');
  await p.waitForFunction(() => scrollY > 0);
});
test('Canvas Motion preview plays once without overwriting edits', async (t) => {
  const p = await open(t, motionRoute);
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await click(p, 680, 366);
  await painted(p, '50');
  await p.evaluate(() => (window.painted = []));
  await click(p, 1213, 248);
  await painted(p, '24');
  await p.evaluate(() => (window.painted = []));
  await painted(p, '50');
  await click(p, 1213, 248);
  await painted(p, '24');
  await click(p, 680, 366);
  await p.keyboard.press('ArrowRight');
  await painted(p, '51');
});

test('Editing keeps the border still and highlights only the selected text', async (t) => {
  const p = await open(t, 'components/forms', 1360, 900, false, true);
  const advance = await holdClock(p);
  await click(p, 210, 392);
  const caret = async () => (await ink(p, 151, 384, 4, 15)).blue;
  assert.ok((await caret()) > 8);
  await p.keyboard.insertText('Canvas');
  await settle(p);
  assert.equal(await caret(), 0);
  assert.ok((await ink(p, 183, 384, 50, 15)).blue > 8);
  for (let i = 0; i < 6; i++) await p.keyboard.press('Shift+ArrowLeft');
  await settle(p);
  assert.deepEqual(await p.locator('textarea').evaluate((el) => [el.selectionStart, el.selectionEnd]), [0, 6]);
  assert.ok(
    await p.evaluate(() => {
      const ctx = document.querySelector('canvas').getContext('2d');
      return ctx.getImageData(165, 392, 1, 1).data[1] < 245 && ctx.getImageData(230, 392, 1, 1).data[1] === 255;
    })
  );
  await advance(80);
  assert.equal((await ink(p, 144, 405, 256, 6)).blue, 0);
});

const menuPixels = (p) =>
  p
    .locator('canvas:not(#navigation)')
    .nth(1)
    .evaluate((c) => {
      const ctx = c.getContext('2d');
      const data = ctx.getImageData(24, 0, 1, c.height).data;
      const rows = [],
        fill = [];
      for (let y = 0; y < c.height; y++) {
        if (data[y * 4 + 3] < 230) continue;
        rows.push(y);
        // The pale blue highlight (#dee6ff) moves over a white menu surface.
        if (data[y * 4 + 1] < 250 && data[y * 4 + 2] > 250) fill.push(y);
      }
      return { first: rows[0], last: rows.at(-1), center: (fill[0] + fill.at(-1)) / 2, height: fill.length };
    });

test('Select opens from the field and glides between rows while the hit targets stay fixed', async (t) => {
  const p = await openSampler(t, true);
  const advance = await holdClock(p);
  await click(p, 645, 391);
  const popup = p.locator('canvas').nth(1);
  await advance(90);
  const half = await menuPixels(p);
  assert.ok(half.first < 3 && half.last > 90 && half.last < 98);
  await advance(100);
  const openMenu = await menuPixels(p);
  assert.ok(openMenu.last >= 189 && Math.abs(openMenu.center - 24) < 1);
  await popup.hover({ position: { x: 115, y: 132 } });
  await advance(65);
  const moving = await menuPixels(p);
  assert.ok(moving.center > 45 && moving.center < 112 && moving.height <= 45, JSON.stringify(moving));
  await p.keyboard.press('ArrowUp');
  await settle(p);
  assert.deepEqual(await menuPixels(p), moving);
  await advance(700);
  assert.ok(Math.abs((await menuPixels(p)).center - 96) < 1);
  await popup.hover({ position: { x: 115, y: 24 } });
  await advance(40);
  assert.ok((await menuPixels(p)).center > 50);
  await popup.click({ position: { x: 115, y: 24 } });
  await settle(p);
  assert.equal(await popup.evaluate((c) => c.style.pointerEvents), 'none');
  await advance(65);
  const closing = await menuPixels(p);
  assert.ok(closing.first < 3 && closing.last > 80 && closing.last < 120);
  await advance(100);
  assert.equal(await popup.count(), 0);
  await click(p, 645, 391);
  await advance(200);
  assert.ok(Math.abs((await menuPixels(p)).center - 24) < 1);
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('Enter');
  await settle(p);
  await advance(150);
  assert.equal(await popup.count(), 0);
  await click(p, 645, 391);
  await advance(200);
  assert.ok(Math.abs((await menuPixels(p)).center - 60) < 1);
});
test('Select opens upward in a narrow viewport and reverses a close without duplicate menus', async (t) => {
  const p = await open(t, 'components/forms', 375, 800, true, true);
  await positionCard(p, '选择器', 598);
  const advance = await holdClock(p);
  const tap = async () => {
    await p.touchscreen.tap(143, 673);
    await settle(p);
  };
  await tap();
  await advance(90);
  const half = await menuPixels(p);
  assert.ok(half.first > 92 && half.first < 100 && half.last >= 189);
  await advance(110);
  await tap();
  await advance(60);
  const closing = await menuPixels(p);
  assert.ok(closing.first > 30 && closing.last >= 189);
  await tap();
  assert.equal(await p.locator('canvas:not(#navigation)').count(), 2);
  assert.deepEqual(await menuPixels(p), closing);
  await advance(200);
  assert.ok((await menuPixels(p)).first < 3);
  await p.keyboard.press('Escape');
  await advance(160);
  assert.equal(await p.locator('canvas:not(#navigation)').count(), 1);
});
test('Slider stays straight and shows pointer and keyboard changes without lag', async (t) => {
  const p = await openSampler(t, true);
  const advance = await holdClock(p);
  await p.mouse.move(1010, 392);
  await settle(p);
  await advance(800);
  assert.equal((await ink(p, 990, 379, 40, 9)).blue, 0);
  await p.mouse.down();
  await p.mouse.move(1182, 389);
  await settle(p);
  await painted(p, '92%');
  assert.equal((await ink(p, 990, 379, 160, 9)).blue, 0);
  assert.ok((await ink(p, 1174, 384, 17, 17)).blue > 35);
  await p.mouse.up();
  await p.keyboard.press('Home');
  await settle(p);
  await painted(p, '0%');
  assert.ok((await ink(p, 949, 384, 17, 17)).blue > 30);
  assert.equal((await ink(p, 990, 379, 210, 26)).blue, 0);
});
test('Button fill is uniform, darkens while held and recovers on release', async (t) => {
  const p = await openSampler(t, true);
  const advance = await holdClock(p);
  const fill = () =>
    p.evaluate(() => {
      const colors = document.querySelector('canvas').getContext('2d').getImageData(230, 576, 100, 20).data;
      return [...new Set(colors.filter((_, i) => i % 4 === 1))];
    });
  await p.mouse.move(240, 587);
  await settle(p);
  await advance(600);
  const hover = await fill();
  assert.equal(hover.length, 1);
  await p.mouse.down();
  await settle(p);
  const held = await fill();
  assert.equal(held.length, 1);
  assert.ok(held[0] < hover[0]);
  await p.mouse.up();
  await settle(p);
  await advance(85);
  assert.deepEqual(await fill(), hover);
  await painted(p, '已点击 1 次');
});

test('Typography guide keeps a clicked UTF-16 offset when the column reflows', async (t) => {
  const p = await open(t, 'docs/text', 375, 840, true);
  await painted(p, '收窄');
  const [x, y, bx, by] = await p.evaluate(() => {
    const [line, pos] = [...window.labels].find(([s]) => s.startsWith('Kinyo Text 把'));
    return [...pos, ...window.labels.get('收窄')];
  });
  const offset = () =>
    p.evaluate(() =>
      window.painted
        .filter((s) => s.includes('UTF-16  '))
        .at(-1)
        .split('  ')
        .at(-1)
    );
  await p.touchscreen.tap(x + 1, y);
  await settle(p);
  assert.equal(await offset(), '0');
  await p.touchscreen.tap(x + 60, y);
  await settle(p);
  const chosen = Number(await offset());
  assert.ok(chosen > 0 && chosen < 10);
  await p.touchscreen.tap(bx, by);
  await painted(p, '加宽');
  assert.equal(Number(await offset()), chosen);
  await p.goto(url + '?lang=en#/docs/text');
  await painted(p, 'Narrow');
});

test('Canvas input clicks skip joined emoji and combining marks, arrows follow painted rows', async (t) => {
  const p = await open(t, 'components/Textarea');
  await click(p, 615, 350);
  const editor = p.locator('textarea');
  const left = await editor.evaluate((e) => parseFloat(e.style.left));
  const value = '👩‍💻e\u0301x';
  await p.keyboard.insertText(value);
  await painted(p, value);
  const right = await editor.evaluate((e) => parseFloat(e.style.left));
  assert.ok(right > left + 10);
  const selected = () => editor.evaluate((e) => e.selectionStart);
  for (let x = left; x < right + 2; x += 3) {
    await click(p, x, 350);
    assert.ok([0, 5, 7, 8].includes(await selected()));
  }
  await click(p, right + 6, 350);
  assert.equal(await selected(), value.length);
  await p.keyboard.press('Enter');
  await p.keyboard.insertText('x');
  await p.keyboard.press('ArrowLeft');
  await p.keyboard.press('ArrowUp');
  assert.equal(await selected(), 0);
  await p.keyboard.press('ArrowDown');
  assert.equal(await selected(), value.length + 1);
});

async function fixture(contents) {
  const result = await build({
    stdin: { contents, resolveDir: process.cwd() },
    bundle: true,
    write: false,
    format: 'iife',
  });
  return result.outputFiles[0].text;
}

test('At 2x resolution a button and grid cell use the same measured ellipsis', async (t) => {
  const p = await browser.newPage();
  t.after(() => p.close());
  await p.addScriptTag({
    content: await fixture(`
    import { Button } from 'motmot-ui/layers';
    import { TableElement } from 'motmot-table';
    import { drawText } from 'motmot-text';
    const value='👩‍💻 canvas typography and long labels';
    const font='500 14pr sans-serif';
    const paint = (tag) => {
      const canvas = document.createElement('canvas');
      const c = canvas.getContext('2d');
      const original=c.fillText.bind(c);
      c.fillText = (...args) => {
        window[tag]=[args[0], args.length, c.measureText(args[0]).width];
        original(...args);
      };
      return {canvas, width:104, height:40, pixelRatio:2};
    };
    const button=new Button(paint('buttonText'));
    button.init({text:value,theme:{font},action(){}});
    const grid=new TableElement(paint('gridText'));
    grid.init({data:[{id:value}],dataConfig:{id:{width:104,label:'ID'}},config:{font,padding:8}});
    const c=paint('directText').canvas.getContext('2d');
    c.font='500 28px sans-serif';
    drawText(c,value,0,0,176);
  `),
  });
  const [button, grid, direct] = await p.evaluate(() => [
    window.buttonText,
    window.gridText,
    window.directText,
  ]);
  assert.ok(direct[0].startsWith('👩‍💻') && direct[0].endsWith('…'));
  assert.equal(direct[1], 3);
  assert.ok(direct[2] <= 176);
  assert.deepEqual(button, direct);
  assert.deepEqual(grid, direct);
});

test('Offscreen worker and main thread render the same paragraph pixels', async (t) => {
  const p = await browser.newPage();
  t.after(() => p.close());
  const script = await fixture(`
    import { layoutText, metrics, drawParagraph } from 'motmot-text';
    const c=new OffscreenCanvas(180,120).getContext('2d');
    c.font='16px monospace';
    const box=layoutText('Canvas words 123. Testing text.',{measure:s=>metrics(c,s).width,width:140,lineHeight:24});
    drawParagraph(c,box,4,6);
    const pixels=c.getImageData(0,0,180,120).data;
    if (typeof document === 'undefined') postMessage(pixels);
    else window.pixels=pixels;
  `);
  await p.addScriptTag({ content: script });
  const result = await p.evaluate(async (source) => {
    const href = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const worker = new Worker(href);
    try {
      const pixels = await new Promise((resolve, reject) => {
        worker.onmessage = (e) => resolve(e.data);
        worker.onerror = (e) => reject(new Error(e.message));
      });
      return pixels.some(Boolean) && pixels.every((v, i) => v === window.pixels[i]);
    } finally {
      worker.terminate();
      URL.revokeObjectURL(href);
    }
  }, script);
  assert.ok(result);
});

test('React guide renders live JSX in the site canvas, switches threads and releases its worker', async (t) => {
  const p = await open(t, 'docs/react');
  await painted(p, '离屏绘制');
  await painted(p, '三种渲染方式同屏对比');
  await painted(p, '152');
  assert.equal(await p.locator('canvas').count(), 1);
  const [x, y] = await p.evaluate(() => window.labels.get('图层缓存'));
  const [wx, wy] = await p.evaluate(() => window.labels.get('Worker'));
  await click(p, x, y + 130);
  await painted(p, '146');
  await painted(p, '6');
  const crop = () => p.screenshot({ clip: { x: x-22, y: y+89, width: 625, height: 145 } });
  const original = await crop();
  await click(p, wx, wy);
  await painted(p, '主线程');
  assert.ok(original.equals(await crop()));
  await click(p, x, y);
  await p.evaluate(() => {window.painted=[]});
  await click(p, x, y + 130);
  await painted(p,'152');
  await painted(p,'0');
  assert.ok(!original.equals(await crop()));
  await click(p, wx, wy);
  await painted(p, '离屏绘制');
  await route(p,'docs/compose');
  await painted(p, '两份独立的绘制图层');
  assert.equal(p.workers().length,0);
  await p.goto(url+'?lang=en#/docs/react');
  await painted(p,'React on Canvas');
  await painted(p,'Compare renderers');
  await painted(p,'Offscreen');
  await readGuide(p, 'Counter.tsx');
  // Reveal only the first few lines. Copy must still include the unpainted tail.
  await p.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => { window.copied = text; } },
    });
    const [, y] = window.labels.get('Counter.tsx');
    window.labels.clear();
    scrollBy(0, y - innerHeight + 150);
  });
  await settle(p);
  const [copyX, copyY] = await p.evaluate(() => window.labels.get('Copy'));
  assert.ok(await p.evaluate(() => window.labels.has('/* @motmot */') && !window.labels.has('    </Canvas>')));
  await click(p, copyX, copyY);
  const source = readFileSync(new URL('../examples/react/Counter.tsx', import.meta.url), 'utf8').trim();
  assert.equal(await p.evaluate(() => window.copied), source);
});

test('home opens the three-way rendering comparison with the current language', async (t) => {
  const p = await open(t);
  await p.evaluate(() => {
    window.open = (href) => { window.opened = href; };
  });
  // The card is culled until it reaches the viewport.
  await p.mouse.move(200, 440);
  await p.mouse.wheel(0, await p.evaluate(() => document.documentElement.scrollHeight));
  await p.waitForFunction(() => window.labels.get('同屏对比')?.[1] < innerHeight - 10);
  await settle(p);
  const [x, y] = await p.evaluate(() => window.labels.get('同屏对比'));
  await click(p, x + 20, y);
  const href = new URL(await p.evaluate(() => window.opened));
  assert.ok(href.pathname.endsWith('/react/'));
  assert.equal(href.searchParams.get('compare'), '1');
  assert.equal(href.searchParams.get('lang'), 'zh');
});

test('home opens the linked operations dashboards in the selected language', async (t) => {
  const p = await open(t);
  await p.evaluate(() => {
    window.open = (href) => { window.opened = href; };
  });
  // The card is culled until it reaches the viewport.
  await p.mouse.move(200, 440);
  await p.mouse.wheel(0, await p.evaluate(() => document.documentElement.scrollHeight));
  await p.waitForFunction(() => window.labels.get('管理端对比')?.[1] < innerHeight - 10);
  await settle(p);
  const [x, y] = await p.evaluate(() => window.labels.get('管理端对比'));
  await click(p, x + 20, y);
  const href = new URL(await p.evaluate(() => window.opened));
  assert.ok(href.pathname.endsWith('/react/admin/'));
  assert.equal(href.searchParams.get('lang'), 'zh');
});

test('Mobile table resamples retained children when only the pixel ratio changes', async (t) => {
  const viewport = { width: 390, height: 844 };
  const p = await browser.newPage({
    viewport, locale: 'zh-CN', deviceScaleFactor: 3, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => { await p.close(); assert.deepEqual(errors, []); });
  // Message now owns a retained layer. Observe its paint as well as the root blit.
  await p.addInitScript(watchLabels, false);
  await p.addInitScript(() => {
    const ctx = CanvasRenderingContext2D.prototype;
    const image = ctx.drawImage;
    ctx.drawImage = function (src, x, y, ...args) {
      if (this.canvas.id === 'site' && src.height > 300)
        window.rows = { x, y, width: src.width, height: src.height };
      return image.call(this, src, x, y, ...args);
    };
  });
  await p.goto(url + '?lang=zh#/examples/table');
  const cdp = await p.context().newCDPSession(p);
  for (const scale of [3, 2, 2.625, 3]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { ...viewport, mobile: true, deviceScaleFactor: scale });
    await p.waitForFunction(dpr => {
      const canvas = document.querySelector('#site');
      return canvas.width === Math.round(390 * dpr) && canvas.height === Math.round(844 * dpr) &&
        canvas.clientWidth === 390 && window.rows?.width === Math.round(350 * dpr);
    }, scale, { timeout: 3000 });
  }
  await p.evaluate(() => scrollTo(0, 400));
  await settle(p);
  const y = await p.evaluate(() => window.rows.y / devicePixelRatio);
  await p.touchscreen.tap(70, y + 20);
  await painted(p, '商品编号 11 · 机械键盘');
  // Sample the solid background above the label on the composited root.
  const background = await p.evaluate(() => {
    const c = document.querySelector('#site');
    return [...c.getContext('2d').getImageData(c.width / 2, c.height - 70 * devicePixelRatio, 1, 1).data];
  });
  assert.deepEqual(background, [16, 16, 16, 255]);
});

test('Fractional mobile DPR preserves one-to-one copies of worker and control pixels', async (t) => {
  const p = await browser.newPage({
    viewport: { width: 412, height: 839 }, locale: 'zh-CN', deviceScaleFactor: 2.625,
    isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  });
  t.after(() => p.close());
  await p.addInitScript(watchLabels);
  await p.addInitScript(() => {
    const ctx = CanvasRenderingContext2D.prototype, draw = ctx.drawImage;
    window.copies = [];
    ctx.drawImage = function (src, x, y, ...args) {
      if (this.canvas.id === 'site' && (src instanceof ImageBitmap || src instanceof OffscreenCanvas)) {
        const { a, d, e, f } = this.getTransform();
        const [w = src.width, h = src.height] = args;
        window.copies.push({
          worker: src instanceof ImageBitmap,
          error: Math.max(Math.abs(x * a + e - Math.round(x * a + e)), Math.abs(y * d + f - Math.round(y * d + f)),
            Math.abs(w * a - src.width), Math.abs(h * d - src.height)),
        });
      }
      return draw.call(this, src, x, y, ...args);
    };
  });
  await p.goto(url + '?lang=zh#/home');
  await settle(p);
  await positionCard(p, '整页都是画布。', 180);
  await p.waitForFunction(() => window.copies.some((c) => c.worker));
  await route(p, 'components');
  const copies = await p.evaluate(() => window.copies);
  assert.ok(copies.some((c) => !c.worker));
  assert.ok(copies.every((c) => c.error < 0.001), JSON.stringify(copies));
});

test('Phone guide draws the prepaint buffer, skips distant text and restores it on return', async (t) => {
  const p = await open(t, 'docs/react', 390, 844, true);
  const sample = () => p.evaluate(() => {
    const ys = [...window.labels.values()].map(([, y]) => y);
    const height = document.querySelector('#site').getBoundingClientRect().height;
    return {
      length: document.documentElement.scrollHeight,
      hasTop: window.labels.has('互动教程'),
      hasBottom: window.labels.has('回到顶部 ↑'),
      buffer: ys.some((y) => y > innerHeight + 50 && y < height),
      outside: ys.filter((y) => y < -32 || y > height + 32),
    };
  });
  const first = await sample();
  assert.deepEqual(first, { length: first.length, hasTop: true, hasBottom: false, buffer: true, outside: [] });
  for (const y of [first.length, 0]) {
    await p.evaluate((y) => {
      window.labels.clear();
      scrollTo(0, y);
    }, y);
    await settle(p);
    assert.deepEqual(await sample(), { ...first, hasTop: y === 0, hasBottom: y !== 0 });
  }
});

test('Phone gestures scroll prepainted pixels and keep the header and content hit targets aligned', async (t) => {
  const p = await open(t, 'components', 390, 844, true);
  const session = await p.context().newCDPSession(p);
  await p.waitForSelector('#navigation');
  const limit = await p.evaluate(() => {
    const proto = CanvasRenderingContext2D.prototype, clear = proto.clearRect;
    window.clears = 0;
    proto.clearRect = function (...args) {
      if (this.canvas.id === 'site') {
        window.clears++;
        // Keep only the current slice's label positions for the tap below.
        window.labels.clear();
      }
      return clear.apply(this, args);
    };
    return document.documentElement.scrollHeight - innerHeight;
  });
  // Send the finger path explicitly across platforms. Measure while the
  // finger is down so post-release momentum cannot leave the first slice.
  const touch = (type, y) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: y === undefined ? [] : [{ x: 26, y }],
    });
  await touch('touchStart', 715);
  for (let y = 683; y >= 395; y -= 32) await touch('touchMove', y);
  await p.waitForFunction(() => scrollY > 200);
  await settle(p);
  assert.ok(await p.evaluate(() => scrollY > 200));
  assert.equal(await p.evaluate(() => window.clears), 0);
  await touch('touchCancel');
  for (const y of [limit, 1250, 820, 1100]) {
    await p.evaluate((y) => scrollTo(0, y), y);
    await settle(p);
    const [top, bottom, bar, actual] = await p.evaluate(() => {
      const rect = document.querySelector('#site').getBoundingClientRect();
      return [rect.top, rect.bottom, document.querySelector('#navigation').getBoundingClientRect().top, scrollY];
    });
    assert.ok(top <= 0 && bottom >= 844);
    assert.equal(bar, 0);
    assert.equal(actual, y);
  }
  const link = await p.evaluate((keys) => {
    const y = document.querySelector('#site').getBoundingClientRect().top;
    for (const [key, label] of keys) {
      const pos = window.labels.get(label);
      if (pos && pos[1] + y > 120 && pos[1] + y < 760) return [key, pos[0], pos[1] + y];
    }
  }, demos.map(({ key, label }) => [key, label]));
  assert.ok(link);
  await p.touchscreen.tap(link[1], link[2]);
  await p.waitForURL((u) => u.hash === '#/components/' + link[0]);
  await settle(p);
  await p.touchscreen.tap(354, 32);
  await painted(p, 'GitHub ↗');
});

test('all seven destinations are reachable and Labs opens its inspector, benchmarks and Wind Farm Town', async (t) => {
  const p = await open(t, 'home', 1440, 880);
  const labels = ['首页', 'Kinyo 2D', 'Kinyo 3D', '文档', '组件库', '示例', '实验'];
  const xs = await p.evaluate((names) => names.map((name) => window.labels.get(name)?.[0]), labels);
  assert.ok(xs.every((x, i) => x && (!i || x > xs[i - 1] + 47)));
  const choose = async (name) => click(p, ...(await p.evaluate((k) => window.labels.get(k), name)));
  await choose('实验');
  await p.waitForURL(/#\/experiments$/);
  await painted(p, '打开实验台');
  assert.ok(!(await p.evaluate(() => window.painted.includes('预览新首页'))));
  await choose('打开实验台');
  await painted(p, '粒子场');
  await p.keyboard.press('Escape');
  await settle(p);
  await p.evaluate(() => {
    window.open = (href) => { window.opened = href; };
  });
  for (const [name, target] of [
    ['千车试验场', 'three/fleet/?lang=zh'],
    ['性能趋势', 'react/trends/?lang=zh'],
    ['管理端对比', 'react/admin/?lang=zh'],
    ['网格竞技场', 'react/?compare=1&lang=zh'],
  ]) {
    await choose(name);
    assert.ok((await p.evaluate(() => window.opened)).endsWith('/' + target), name);
  }
  await readGuide(p, '风电小镇');
  await choose('风电小镇');
  assert.ok((await p.evaluate(() => window.opened)).endsWith('/three/wind-town/?lang=zh'));
  await choose('首页');
  await p.waitForURL(/#\/home$/);
  assert.ok(!(await p.title()).includes('预览'));
});

test('Old desktop bookmarks open the Labs directory without mounting a player', async (t) => {
  const p = await open(t, 'experiments');
  await p.addInitScript(() => {
    window.glRequests = 0;
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      if (kind === 'webgl2') window.glRequests++;
      return get.call(this, kind, ...args);
    };
  });
  const old = new URL(url);
  old.searchParams.set('lang', 'en');
  old.hash = '/experiments/desktop';
  await p.goto(old.href);
  await painted(p, 'Open Canvas Lab');
  await painted(p, 'Fleet test');
  assert.equal(await p.title(), 'Labs · Kinyo');
  assert.equal(await p.evaluate(() => window.glRequests), 0);
  const text = await p.evaluate(() => window.painted.join(' '));
  assert.doesNotMatch(text, /Desktop player|Preview homepage|Home preview|Expand/);
});

test('Kinyo 3D uses real screen and key picks, view controls and component deep links', async (t) => {
  const p = await open(t, 'experiments', 1440, 880);
  await p.evaluate(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (frame, ...args) {
      if (this.canvas.id === 'site' && args.length === 4 && frame.width * 4 === frame.height * 5) {
        window.instrument = frame;
        window.box = args;
      }
      return draw.call(this, frame, ...args);
    };
    window.open = (href) => {
      window.opened = href;
    };
  });
  const choose = async (name) => click(p, ...(await p.evaluate((k) => window.labels.get(k), name)));
  await choose('Kinyo 3D');
  await p.waitForURL(/#\/3d$/);
  await p.waitForFunction(() => window.box);
  const [x, y, w, h] = await p.evaluate(() => window.box);
  const read = async () => p.evaluate(() => window.painted.filter((s) => s.includes('%   /   ')).at(-1));
  const before = await read();
  await click(p, x + w * 0.365, y + h * 0.292);
  assert.notEqual(await read(), before);
  assert.match(await read(), /三角波/);
  await click(p, x + w * 0.74, y + h * 0.71);
  assert.match(await read(), /16$/);
  await choose('正视');
  await painted(p, '透视');
  await choose('拆解');
  await painted(p, '组装');
  await choose('复位');
  assert.equal(await read(), before);
  await p.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await settle(p);
  await choose('Pad3D');
  assert.match(await p.evaluate(() => window.opened), /three\/components\/\?lang=zh#Pad3D$/);
  await choose('文档');
  await p.waitForFunction(() => window.instrument.width === 0);
});

test('touch navigation opens Kinyo 3D and Labs, with source access when WebGL is unavailable', async (t) => {
  const p = await open(t, '2d', 390, 844, true);
  await p.evaluate(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      return kind === 'webgl2' ? null : get.call(this, kind, ...args);
    };
    window.open = (href) => {
      window.opened = href;
    };
  });
  await p.touchscreen.tap(350, 30);
  await tapLabel(p, 'Kinyo 3D');
  await painted(p, '预览合成器需要 WebGL 2');
  await tapLabel(p, '查看源码');
  await p.waitForFunction(() => window.opened?.endsWith('/example/studio.js'));
  await p.touchscreen.tap(350, 30);
  await tapLabel(p, '实验');
  await painted(p, '打开实验台');
  await tapLabel(p, '打开实验台');
  await painted(p, '粒子场');
});
