import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const site = fileURLToPath(new URL('./', import.meta.url));
const root = fileURLToPath(new URL('../', import.meta.url));
const name = 'motmot-starter';
const packages = ['motmot', 'motmot-layout', 'motmot-text', 'motmot-ui'];
export const starterLessons = [
  'bookmark.tsx',
  'first.tsx',
  'curve.ts',
  'demo.tsx',
  'plain.ts',
  'main.tsx',
  'main.ts',
];

// Ship the same built packages as the site, even before the preview is on npm.
// Build in a fresh folder and zip an explicit list to exclude local project files.
export async function buildStarter() {
  const temp = await mkdtemp(join(tmpdir(), name + '-'));
  try {
    const folder = join(temp, name);
    const vendor = join(folder, 'vendor');
    await mkdir(vendor, { recursive: true });
    const sources = packages.map((pkg) => (pkg === 'motmot' ? root : join(root, 'packages', pkg)));
    const { stdout } = await run(
      'npm',
      ['pack', ...sources, '--pack-destination', vendor, '--json', '--offline', '--ignore-scripts'],
      { cwd: temp }
    );
    const packed = JSON.parse(stdout);
    const project = JSON.parse(await readFile(join(site, 'starter/package.json'), 'utf8'));
    project.dependencies = {};
    const files = ['package.json', 'tsconfig.json', 'index.html', 'README.md', ...starterLessons];
    for (const pkg of packages) {
      const entry = packed.find((p) => p.name === pkg);
      if (!entry?.files.some((file) => file.path === 'dist/index.js')) {
        throw Error('Missing build for ' + pkg + '. Run npm run setup from the Motmot root.');
      }
      const path = 'vendor/' + entry.filename;
      files.push(path);
      project.dependencies[pkg] = 'file:./' + path;
    }
    await writeFile(join(folder, 'package.json'), JSON.stringify(project, null, 2) + '\n');
    for (const file of ['tsconfig.json', 'index.html', 'README.md']) {
      await copyFile(join(site, 'starter', file), join(folder, file));
    }
    for (const file of starterLessons) {
      await copyFile(join(site, 'src/lesson', file), join(folder, file));
    }
    // Make the skill usable outside the framework checkout, with the same
    // examples and reference pages in both downloads.
    const skill = '.agents/skills/motmot';
    const target = join(folder, skill);
    await mkdir(join(target, 'agents'), { recursive: true });
    await mkdir(join(target, 'references'), { recursive: true });
    const docs = 'packages/native/docs';
    const skillFiles = ['SKILL.md', 'agents/openai.yaml'];
    const guide = await readFile(join(root, skill, 'SKILL.md'), 'utf8');
    await writeFile(
      join(target, 'SKILL.md'),
      guide
        .replaceAll('../../../' + docs + '/', 'references/')
        .replaceAll('../../../site/src/lesson/', 'references/')
    );
    for (const file of ['first.tsx', 'bookmark.tsx']) {
      await copyFile(join(folder, file), join(target, 'references', file));
      skillFiles.push('references/' + file);
    }
    await copyFile(join(root, skill, 'agents/openai.yaml'), join(target, 'agents/openai.yaml'));
    for (const file of ['native-ui.md', 'utilities.md', 'semantics.md', 'selection.md', 'batching.md']) {
      const source = await readFile(join(root, docs, file), 'utf8');
      await writeFile(
        join(target, 'references', file),
        source.replaceAll(
          '](../test/',
          '](https://github.com/yamiyang/motmot/blob/master/packages/native/test/'
        )
      );
      skillFiles.push('references/' + file);
    }
    files.push(...skillFiles.map((file) => skill + '/' + file));
    const standalone = 'motmot-skill.zip';
    await run('zip', ['-Xq', join(temp, standalone), ...skillFiles.map((file) => 'motmot/' + file)], {
      cwd: join(folder, '.agents/skills'),
    });
    const archive = name + '.zip';
    await run('zip', ['-Xq', archive, ...files.map((file) => name + '/' + file)], { cwd: temp });
    await mkdir(join(site, 'dist'), { recursive: true });
    for (const file of [archive, standalone]) {
      await copyFile(join(temp, file), join(site, 'dist', file));
      await copyFile(join(temp, file), join(site, file));
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
