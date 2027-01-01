import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Bundle the public build so this runs from file:// as well as GitHub Pages.
const here = fileURLToPath(new URL('.', import.meta.url));
const app = await build({
  absWorkingDir: here,
  entryPoints: ['main.ts'],
  alias: { '@kinyo/ui/core': '../../dist/index.js' },
  bundle: true,
  target: 'es2020',
  write: false,
  minify: true,
});
const shell = await readFile(new URL('shell.html', import.meta.url), 'utf8');
await writeFile(
  new URL('index.html', import.meta.url),
  shell.replace('/*bundle*/', () => app.outputFiles[0].text)
);
