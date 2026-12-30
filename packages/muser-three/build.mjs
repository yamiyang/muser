import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
const { outputFiles } = await build({
  entryPoints: ['example/main.js'],
  minify: true,
  legalComments: 'inline',
  write: false,
  bundle: true,
  format: 'iife',
  target: 'es2022',
});
const license = await readFile('node_modules/three/LICENSE', 'utf8');
const shell = await readFile('example/index.html', 'utf8');
const html = shell
  .replace('<!--three-->', () => '<!--\n' + license + '\n-->')
  .replace('/*bundle*/', () => outputFiles[0].text.replaceAll('</script', '<\\/script'));
await writeFile('dist/index.html', html);
