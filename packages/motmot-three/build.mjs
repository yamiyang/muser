import { transformPlugin } from './compiler/index.mjs';
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const license = await readFile('node_modules/three/LICENSE', 'utf8');

async function page(entry, template, destination) {
  const { outputFiles } = await build({
    entryPoints: [entry],
    plugins: [transformPlugin()],
    minify: true,
    legalComments: 'inline',
    write: false,
    bundle: true,
    format: 'iife',
    target: 'es2022',
  });
  const shell = await readFile(template, 'utf8');
  const html = shell
    .replace('<!--three-->', () => '<!--\n' + license + '\n-->')
    .replace('/*bundle*/', () => outputFiles[0].text.replaceAll('</script', '<\\/script'));
  await mkdir(destination, { recursive: true });
  await writeFile(destination + '/index.html', html);
}

await page('example/main.js', 'example/index.html', 'dist');
await page('example/fleet-page.js', 'example/fleet.html', 'dist/fleet');
await page('example/components.js', 'example/components.html', 'dist/components');
await page('example/wind-town.js', 'example/wind-town.html', 'dist/wind-town');
