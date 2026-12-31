import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const site = fileURLToPath(new URL('./', import.meta.url));
const root = fileURLToPath(new URL('../', import.meta.url));
const name = 'muser-starter';
const packages = ['muser', 'muser-app', 'muser-layout', 'muser-text', 'muser-ui'];
const lesson = ['curve.ts', 'demo.tsx', 'plain.ts', 'main.tsx', 'main.ts'];

// Ship the same built packages as the site, even before the preview is on npm.
// Build in a fresh folder and zip an explicit list to exclude local project files.
export async function buildStarter() {
  const temp = await mkdtemp(join(tmpdir(), name + '-'));
  try {
    const folder = join(temp, name);
    const vendor = join(folder, 'vendor');
    await mkdir(vendor, { recursive: true });
    const sources = packages.map((pkg) => (pkg === 'muser' ? root : join(root, 'packages', pkg)));
    const { stdout } = await run(
      'npm',
      ['pack', ...sources, '--pack-destination', vendor, '--json', '--offline', '--ignore-scripts'],
      { cwd: temp }
    );
    const packed = JSON.parse(stdout);
    const project = JSON.parse(await readFile(join(site, 'starter/package.json'), 'utf8'));
    project.dependencies = {};
    const files = ['package.json', 'tsconfig.json', 'index.html', 'README.md', ...lesson];
    for (const pkg of packages) {
      const entry = packed.find((p) => p.name === pkg);
      if (!entry?.files.some((file) => file.path === 'dist/index.js')) {
        throw Error('Missing build for ' + pkg + '. Run npm run setup from the Muser root.');
      }
      const path = 'vendor/' + entry.filename;
      files.push(path);
      project.dependencies[pkg] = 'file:./' + path;
    }
    await writeFile(join(folder, 'package.json'), JSON.stringify(project, null, 2) + '\n');
    for (const file of ['tsconfig.json', 'index.html', 'README.md']) {
      await copyFile(join(site, 'starter', file), join(folder, file));
    }
    for (const file of lesson) {
      await copyFile(join(site, 'src/lesson', file), join(folder, file));
    }
    const archive = name + '.zip';
    await run('zip', ['-Xq', archive, ...files.map((file) => name + '/' + file)], { cwd: temp });
    await mkdir(join(site, 'dist'), { recursive: true });
    await copyFile(join(temp, archive), join(site, 'dist', archive));
    await copyFile(join(temp, archive), join(site, archive));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
