import '../examples/blocks/build.mjs';
import { fileURLToPath } from 'node:url';
import muser from '../packages/vite-plugin-muser/src/index.mjs';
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
    'muser-react': fileURLToPath(new URL('../packages/muser-react/dist/index.js', import.meta.url)),
  },
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [
    {
      name: 'muser',
      setup(b) {
        b.onLoad({ filter: /Track\.tsx$/ }, async ({ path }) => ({
          contents: muser().transform(await readFile(path, 'utf8'), path).code,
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
    contents: `export { createClassic } from './classic.js'; export { createPhone } from './phone.js'; export { createDesktop } from './desktop.js'; export { createStudio } from './studio.js';`,
    resolveDir: fileURLToPath(new URL('../packages/muser-three/example/', import.meta.url)),
  },
  bundle: true,
  minify: true,
  write: false,
  target: 'es2022',
  format: 'iife',
  globalName: 'Devices',
});
const license = await readFile('../packages/muser-three/node_modules/three/LICENSE', 'utf8');
const app = await build({
  define: {
    MUSER_VERSION: JSON.stringify(JSON.parse(await readFile('../package.json', 'utf8')).version),
    RENDER_WORKER: JSON.stringify(worker.outputFiles[0].text),
    BLOCK_SOURCE: JSON.stringify(await readFile('../examples/blocks/main.ts', 'utf8')),
    TEXT_SOURCE: JSON.stringify(await readFile('../examples/text/main.ts', 'utf8')),
    REACT_SOURCE: JSON.stringify(await readFile('../examples/react/Counter.tsx', 'utf8')),
    TABLE_SOURCE: JSON.stringify(await readFile('../examples/table/main.ts', 'utf8')),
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
      'const SITE_MEDIA = ' + JSON.stringify(media) + ';\n' +
      app.outputFiles[0].text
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
