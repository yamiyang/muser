import '../examples/blocks/build.mjs';
import { readHistory } from '../examples/react/bench/history.mjs';
import { compareGrid } from '../examples/react/bench/comparison.mjs';

// Only ship the default comparison. The full ledger lives in the trends report.
const latest = readHistory().records.at(-1);
const benchmark = {
  rows: compareGrid(latest, 2400, 2400),
  revision: (latest.commit || latest.id).slice(0, 7),
  cpu: latest.cpu, browser: latest.browser.split('.')[0], react: latest.react,
  firstRounds: latest.firstRounds, rounds: latest.rounds, steps: latest.steps,
};
import { execFileSync } from 'node:child_process';
import { buildStarter, starterLessons, publicExample } from './starter.mjs';
import { fileURLToPath } from 'node:url';
import motmot from '../packages/vite-plugin-motmot/src/index.mjs';
import { build } from 'esbuild';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
// Inline the worker as well so the same artifact works from Pages and file://.
const worker = await build({
  entryPoints: ['src/render.worker.ts'],
  bundle: true,
  write: false,
  minify: true,
  target: 'es2020',
  supported: { 'class-field': true },
});
// Compile the same opted-in JSX as Vite. Delay React initialization until the guide opens.
const demo = await build({
  entryPoints: ['../examples/react/embed.tsx'],
  jsx: 'automatic',
  bundle: true,
  minify: true,
  write: false,
  target: 'es2020',
  supported: { 'class-field': true },
  format: 'iife',
  globalName: 'ReactDemo',
  alias: {
    react: fileURLToPath(new URL('../examples/react/node_modules/react', import.meta.url)),
    'motmot-react': fileURLToPath(new URL('../packages/motmot-react/dist/index.js', import.meta.url)),
  },
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [
    {
      name: 'motmot',
      setup(b) {
        b.onLoad({ filter: /Track\.tsx$/ }, async ({ path }) => ({
          contents: motmot().transform(await readFile(path, 'utf8'), path).code,
          loader: 'tsx',
        }));
      },
    },
  ],
});
// Instantiate Three.js only when the home showcase enters the viewport.
// Keeping the bundle inside its factory also supports the single-file site.
const devices = await build({
  stdin: {
    contents: `export { createClassic } from './classic.js'; export { createPhone } from './phone.js'; export { createStudio } from './studio.js';`,
    resolveDir: fileURLToPath(new URL('../packages/motmot-three/example/', import.meta.url)),
  },
  bundle: true,
  minify: true,
  write: false,
  target: 'es2022',
  format: 'iife',
  globalName: 'Devices',
});
const license = await readFile('../packages/motmot-three/node_modules/three/LICENSE', 'utf8');
// The preview, copied source and starter use the same checked lesson files.
const lesson = {};
for (const name of [...starterLessons, 'counters.tsx', 'pair-entry.tsx', 'timer.ts', 'editor.tsx', 'compose.tsx', 'motion.tsx', 'embedded-canvas.tsx', 'responsive-canvas.tsx', 'frame-cache.tsx'])
  lesson[name] = publicExample(await readFile('src/lesson/' + name, 'utf8')).trim();
const app = await build({
  jsx: 'automatic',
  jsxImportSource: '@kinyo/ui',
  alias: { '@kinyo/ui': 'motmot' },
  define: {
    GRID_COMPARISON: JSON.stringify(benchmark),
    RENDERER_COMPARISON: JSON.stringify(JSON.parse(await readFile('../benchmarks/renderer-comparison.json', 'utf8'))),
    MOTMOT_VERSION: JSON.stringify(JSON.parse(await readFile('../package.json', 'utf8')).version),
    RENDER_WORKER: JSON.stringify(worker.outputFiles[0].text),
    LESSON_SOURCE: JSON.stringify(lesson),
    BLOCK_SOURCE: JSON.stringify(publicExample(await readFile('../examples/blocks/main.ts', 'utf8'))),
    TEXT_SOURCE: JSON.stringify(publicExample(await readFile('../examples/text/main.ts', 'utf8'))),
    REACT_SOURCE: JSON.stringify(await readFile('../examples/react/Counter.tsx', 'utf8')),
    TABLE_SOURCE: JSON.stringify(publicExample(await readFile('../examples/table/main.ts', 'utf8'))),
  },
  entryPoints: ['src/main.ts'],
  bundle: true,
  write: false,
  minify: true,
  target: 'es2020',
  supported: { 'class-field': true },
});
const html = await readFile('src/shell.html', 'utf8');
function page(media) {
  return html.replace(
    '/*bundle*/',
    () =>
      '/*' +
      license +
      '*/\nfunction loadDevices(){' +
      devices.outputFiles[0].text.replaceAll('</script', '<\\/script') +
      '\nreturn Devices;}\n' +
      'function loadReactDemo(){' +
      demo.outputFiles[0].text +
      '\nreturn ReactDemo;}\n' +
      'const SITE_MEDIA = ' +
      JSON.stringify(media) +
      ';\n' +
      app.outputFiles[0].text.replaceAll('</script', '<\\/script')
  );
}

// file:// media can taint the canvas and break pixel inspection. Inline only
// in the standalone artifact. Pages loads each asset when its demo mounts.
const inline = {};
await mkdir('dist/media', { recursive: true });
for (const name of ['peaks.webp', 'river.webm', 'river-poster.webp']) {
  const path = 'media/' + name;
  const type = name.endsWith('.webm') ? 'video/webm' : 'image/webp';
  inline[path] = 'data:' + type + ';base64,' + (await readFile(path)).toString('base64');
  await copyFile(path, 'dist/' + path);
}
await writeFile('dist/index.html', page({}));
await writeFile('index.html', page(inline));
// A separate preview entry leaves the formal site and its code path intact.
const docsPreview = await build({
  entryPoints: ['src/docs-preview.tsx'],
  jsx: 'automatic',
  jsxImportSource: '@kinyo/ui',
  alias: { '@kinyo/ui': 'motmot' },
  define: { LESSON_SOURCE: JSON.stringify({ 'bookmark.tsx': lesson['bookmark.tsx'], 'first.tsx': lesson['first.tsx'] }) },
  target: 'es2020',
  bundle: true,
  minify: true,
  write: false,
});
await mkdir('dist/docs-preview', { recursive: true });
const previewHtml = await readFile('src/docs-preview.html', 'utf8');
await writeFile('dist/docs-preview/index.html', previewHtml.replace(
  '/*bundle*/', () => docsPreview.outputFiles[0].text.replaceAll('</script', '<\\/script')
));


// The standalone examples work on file:// as well as under the Pages subpath.
execFileSync(process.execPath, ['../packages/native/example/build.cjs'], { stdio: 'inherit' });
await mkdir('dist/native', { recursive: true });
await copyFile('../packages/native/example/dist/index.html', 'dist/native/chat.html');
await copyFile('../packages/native/example/dist/curves.html', 'dist/native/curves.html');
await buildStarter();
