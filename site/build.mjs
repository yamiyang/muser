import '../examples/blocks/build.mjs';
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
// Inline the worker as well so the same artifact works from Pages and file://.
const worker = await build({
  entryPoints: ['src/render.worker.ts'],
  bundle: true,
  write: false,
  minify: true,
  target: 'es2020',
});
const app = await build({
  define: {
    RENDER_WORKER: JSON.stringify(worker.outputFiles[0].text),
    BLOCK_SOURCE: JSON.stringify(await readFile('../examples/blocks/main.ts', 'utf8')),
    TEXT_SOURCE: JSON.stringify(await readFile('../examples/text/main.ts', 'utf8')),
    TABLE_SOURCE: JSON.stringify(await readFile('../examples/table/main.ts', 'utf8')),
  },
  entryPoints: ['src/main.ts'],
  bundle: true,
  write: false,
  minify: true,
  target: 'es2020',
});
const html = await readFile('src/shell.html', 'utf8');
await writeFile(
  'index.html',
  html.replace('/*bundle*/', () => app.outputFiles[0].text)
);
