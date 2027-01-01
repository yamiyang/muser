import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { packRelease } from '../scripts/pack-release.mjs';
import { publicExample } from './starter.mjs';
import ts from '../packages/native/node_modules/typescript/lib/typescript.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const site = join(root, 'site');
const require = createRequire(import.meta.url);
const source = await build({
  absWorkingDir: site,
  entryPoints: ['src/catalog.ts'],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  write: false,
  external: ['motmot-ui/layers'],
});

function examples(lang) {
  const catalog = {};
  new Function('exports', 'module', 'require', 'window', 'location', source.outputFiles[0].text)(
    catalog, catalog, require, {}, { href: 'https://yamiyang.github.io/kinyo/?lang=' + lang }
  );
  return catalog.exports;
}

const documents = [
  'README.md', 'README_CN.md', 'docs/inspector.md', '.agents/skills/kinyo/SKILL.md',
  ...await Promise.all(['packages/native', 'packages/motmot-ui'].map(async (dir) => [
    dir + '/README.md', dir + '/README_CN.md',
    ...(await readdir(join(root, dir, 'docs'))).filter(file => file.endsWith('.md')).map(file => dir + '/docs/' + file),
  ])).then(items => items.flat()),
];

async function writeMarkdownExamples(project, add) {
  for (const doc of documents) {
    const markdown = await readFile(join(root, doc), 'utf8');
    const snippets = [...markdown.matchAll(/^```(tsx?|js)(?: [^\n]*)?\n([\s\S]*?)^```/gm)];
    const folder = doc.replaceAll('/', '-');
    for (const [index, [, ext, code]] of snippets.entries()) {
      let name = folder + '-' + index + '.' + ext;
      let text = code;
      if (doc === 'docs/inspector.md') {
        text = "declare global { interface ImportMeta { readonly env: { readonly DEV: boolean } } }\n" + code;
      }
      if (doc.endsWith('/batching.md')) {
        text = "import { createApp } from '@kinyo/ui'\ndeclare const app: ReturnType<typeof createApp>\n" + code;
      }
      if (doc.endsWith('/semantics.md')) {
        if (code.startsWith('const canvas')) {
          text = "import { createApp } from '@kinyo/ui'\ndeclare const app: ReturnType<typeof createApp>\n" + code;
        } else if (code.includes('const surface = page.locator')) {
          text = "import type { Page } from 'playwright'\ndeclare const page: Page\n" + code;
        } else if (ext === 'tsx' && code.startsWith('<Paint')) {
          text = "import { Paint } from '@kinyo/ui'\ndeclare function play(): void\ndeclare const renderCurve: (frame: import('@kinyo/ui').Drawing<{}>) => void\n" + code;
        }
      }
      if (doc === 'packages/native/README_CN.md' || doc === 'packages/native/README.md') {
        name = index === 0 ? folder + '/curve.ts' : folder + '/main-' + index + '.' + ext;
      }
      assert.doesNotMatch(code, /from ['"]motmot(?:[-/'"])/, doc);
      await add(name, text);
    }
  }
}

test('published documentation and starter compile against the exact packed npm release', async (t) => {
  const project = await mkdtemp(join(tmpdir(), 'kinyo-verify-docs-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const supplied = process.env.KINYO_RELEASE_TARBALL;
  const packed = supplied ? undefined : await packRelease(project);
  const tarball = supplied ? resolve(supplied) : join(project, packed.filename);
  await writeFile(join(project, 'package.json'), '{"private":true}');
  execFileSync('npm', ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', tarball], { cwd: project });
  const installed = createRequire(join(project, 'package.json'));
  const release = installed('@kinyo/ui/package.json');
  assert.equal(release.version, require(join(root, 'package.json')).version);
  assert.equal(installed('@kinyo/ui/core').VERSION, release.version);
  // Companion repositories can keep version pins for their own release guides.
  // Their code examples are still compiled against this release below.
  for (const doc of documents.filter(path => !path.startsWith('packages/motmot-ui/'))) {
    const content = await readFile(join(root, doc), 'utf8');
    for (const [, version] of content.matchAll(/npm install @kinyo\/ui@([0-9][\w.-]*)/g))
      assert.equal(version, release.version, doc);
    for (const [, version] of content.matchAll(/npm install https:\/\/yamiyang\.github\.io\/kinyo\/downloads\/kinyo-ui-([0-9][\w.-]*)\.tgz/g))
      assert.equal(version, release.version, doc);
  }
  for (const entry of ['@kinyo/ui', '@kinyo/ui/runtime', '@kinyo/ui/controls']) {
    assert.equal('mot' in installed(entry), false, entry);
  }
  assert.equal(typeof installed('@kinyo/ui').component, 'function');
  const archived = execFileSync('tar', ['-tf', tarball], { encoding: 'utf8' });
  assert.doesNotMatch(archived, /legacy-runtime/, basename(tarball));

  const files = [];
  await symlink(join(site, 'node_modules/playwright'), join(project, 'node_modules/playwright'), 'junction');
  const add = async (name, content) => {
    const path = join(project, name);
    if (name.includes('/')) await mkdir(join(project, name.slice(0, name.lastIndexOf('/'))), { recursive: true });
    await writeFile(path, content);
    files.push(path);
  };
  let galleryCount = 0;
  for (const lang of ['zh', 'en']) {
    const { demos, snippet } = examples(lang);
    for (const demo of demos) {
      for (const mode of ['tsx', 'ts', 'element']) {
        await add(lang + '-' + demo.key + '-' + mode + (mode === 'tsx' ? '.tsx' : '.ts'), snippet(demo, mode, 'npm'));
        galleryCount++;
      }
    }
  }
  await writeMarkdownExamples(project, add);
  for (const name of await readdir(join(site, 'src/lesson'))) {
    if (/\.tsx?$/.test(name)) await add(name, await readFile(join(site, 'src/lesson', name), 'utf8'));
  }
  for (const name of ['blocks', 'table', 'text']) {
    await add(name + '.ts', publicExample(await readFile(join(root, 'examples', name, 'main.ts'), 'utf8')));
  }
  for (const name of ['main.ts', 'curves/main.tsx', 'curves/curve.ts']) {
    await add('native/' + name, await readFile(join(root, 'packages/native/example', name), 'utf8'));
  }
  const config = {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    jsxImportSource: '@kinyo/ui',
    strict: true, skipLibCheck: true, types: [], noEmit: true,
  };
  const result = ts.getPreEmitDiagnostics(ts.createProgram(files, config));
  assert.equal(result.length, 0, ts.formatDiagnosticsWithColorAndContext(result, {
    getCurrentDirectory: () => project, getCanonicalFileName: (name) => name, getNewLine: () => '\n',
  }));
  t.diagnostic(`${files.length} snippets checked, including ${galleryCount} gallery examples`);

  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const name of ['greeting', 'first', 'settings', 'swatch', 'embedded-canvas', 'responsive-canvas']) {
    const bundle = await build({
      absWorkingDir: project,
      stdin: {
        contents: await readFile(join(project, name + '.tsx'), 'utf8') + '\nexport { app };',
        loader: 'tsx', resolveDir: project,
      },
      bundle: true, write: false, format: 'iife', globalName: 'Lesson',
      jsx: 'automatic', jsxImportSource: '@kinyo/ui',
    });
    const page = await browser.newPage({ locale: 'zh-CN' });
    try {
      const fullscreen = name === 'greeting' || name === 'first';
      const embedded = name.endsWith('-canvas');
      await page.setContent(fullscreen
        ? '<body></body>'
        : embedded
          ? '<canvas id="untouched"></canvas><canvas id="preview" style="width:300px;height:180px"></canvas>'
          : '<canvas></canvas>');
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const canvas = embedded ? page.locator('#preview') : page.locator('canvas').first();
      if (embedded) {
        const fixed = name === 'embedded-canvas';
        const size = () => canvas.evaluate(node => [node.clientWidth, node.clientHeight]);
        assert.deepEqual(await size(), fixed ? [640, 360] : [300, 180]);
        if (fixed) {
          await page.evaluate(() => Lesson.app.resize(480, 270));
        } else {
          await canvas.evaluate(node => Object.assign(node.style, { width: '420px', height: '230px' }));
          await page.waitForFunction(() => document.querySelector('#preview').width === 420);
        }
        assert.deepEqual(await size(), fixed ? [480, 270] : [420, 230]);
        assert.equal(await page.locator('#untouched').evaluate(node => node.width), 300);
      }
      const first = await canvas.evaluate(element => element.toDataURL());
      if (fullscreen) {
        assert.equal(await page.locator('canvas').count(), 1);
        const bounds = await canvas.boundingBox();
        assert.deepEqual(bounds, { x: 0, y: 0, ...page.viewportSize() });
      }
      assert.equal(await canvas.evaluate(element => element.width) > 0, true);
      const hasPixels = await canvas.evaluate(element => element.getContext('2d')
        .getImageData(0, 0, element.width, element.height).data.some(value => value));
      assert.equal(hasPixels, true, name);
      if (name === 'greeting') {
        assert.equal(await page.evaluate(() => Lesson.app.snapshot().items.some(i => i.name === '你好，Kinyo')), true);
      }
      if (name === 'settings' || name === 'first') {
        if (name === 'first') {
          await page.getByRole('button', { name: '收藏', exact: true }).click();
        } else {
          await page.evaluate(() => Lesson.app.find('increment-A').focus());
        }
        if (name === 'settings') await page.keyboard.press('Enter');
        await page.evaluate(() => Lesson.app.flush());
        const names = await page.evaluate(() => Lesson.app.snapshot().items.map(i => i.name));
        if (name === 'settings') {
          assert.ok(names.includes('A: 1 × 2 = 2'));
          assert.ok(names.includes('B: 0 × 2 = 0'));
        } else {
          assert.ok(names.includes('已收藏'));
        }
      }
      if (name === 'swatch') {
        const box = await canvas.boundingBox();
        await page.mouse.click(box.x + 12, box.y + 12);
        await page.waitForFunction(previous => document.querySelector('canvas').toDataURL() !== previous, first);
      }
      await page.evaluate(() => Lesson.app.unmount());
      if (embedded) assert.equal(await canvas.count(), 1);
    } finally {
      await page.close();
    }
  }
});
