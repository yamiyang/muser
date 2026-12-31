import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const out = fileURLToPath(new URL('../dist/admin/', import.meta.url));
await mkdir(out, { recursive: true });
for (const mode of ['dom', 'motmot', 'index']) {
  const entry = mode + '-entry.ts';
  const result = await build({
    absWorkingDir: fileURLToPath(new URL('.', import.meta.url)),
    entryPoints: [entry],
    bundle: true,
    minify: true,
    write: false,
    metafile: true,
    jsx: 'automatic',
    target: 'es2020',
    supported: { 'class-field': true },
    define: { 'process.env.NODE_ENV': '"production"' },
    format: 'iife',
  });
  const deps = Object.keys(result.metafile.inputs);
  const react = deps.some((k) => /(^|\/)node_modules\/(react|react-dom|react-reconciler)\//.test(k));
  const motmot = deps.some((k) => k.endsWith('dist/element.js') || k.endsWith('dist/esm/element.js'));
  if (
    (mode === 'dom') !== react ||
    (mode === 'motmot') !== motmot ||
    deps.some((k) => k.includes('motmot-react/'))
  )
    throw Error('Unexpected renderer dependencies for ' + mode + ': ' + deps.join(', '));
  const content = result.outputFiles[0].contents;
  const file = mode + '-' + createHash('sha256').update(content).digest('hex').slice(0, 10) + '.js';
  const html = await readFile(new URL(mode + '.html', import.meta.url), 'utf8');
  await writeFile(out + file, content);
  await writeFile(out + mode + '.html', html.replace('./' + entry, './' + file));
  console.log('admin/' + file, content.length + ' bytes');
}
