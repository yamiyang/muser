import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packRelease } from '../scripts/pack-release.mjs';
import { promisify } from 'node:util';

const run = promisify(execFile);
const site = fileURLToPath(new URL('./', import.meta.url));
const root = fileURLToPath(new URL('../', import.meta.url));
const name = 'kinyo-starter';
export const starterLessons = [
  'bookmark.tsx',
  'first.tsx',
  'greeting.tsx',
  'settings.tsx',
  'swatch.tsx',
  'curve.ts',
  'demo.tsx',
  'plain.ts',
  'main.tsx',
  'main.ts',
];

const publicImports = {
  motmot: '@kinyo/ui',
  'motmot/core': '@kinyo/ui/core',
  'motmot/runtime': '@kinyo/ui/runtime',
  'motmot-ui/layers': '@kinyo/ui/layers',
  'motmot-text': '@kinyo/ui/text',
  'motmot-layout': '@kinyo/ui/layout',
  'motmot-ui': '@kinyo/ui/controls',
  'motmot-table': '@kinyo/ui/table',
};

export function publicExample(source) {
  return source.replace(/\b(from\s+)(['"])(motmot[\w/-]*)\2/g, (match, prefix, quote, spec) =>
    publicImports[spec] ? prefix + quote + publicImports[spec] + quote : match,
  );
}

// Bundle the exact public package so tutorials also work before registry propagation.
export async function buildStarter() {
  const temp = await mkdtemp(join(tmpdir(), name + '-'));
  try {
    const folder = join(temp, name);
    const vendor = join(folder, 'vendor');
    await mkdir(vendor, { recursive: true });
    const packed = await packRelease(vendor);
    const downloads = join(site, 'dist', 'downloads');
    await mkdir(downloads, { recursive: true });
    await copyFile(join(vendor, packed.filename), join(downloads, packed.filename));
    const project = JSON.parse(await readFile(join(site, 'starter/package.json'), 'utf8'));
    const dependency = 'vendor/' + packed.filename;
    project.dependencies = { [packed.name]: 'file:./' + dependency };
    const files = ['package.json', 'tsconfig.json', 'index.html', 'README.md', ...starterLessons, dependency];
    await writeFile(join(folder, 'package.json'), JSON.stringify(project, null, 2) + '\n');
    for (const file of ['tsconfig.json', 'index.html', 'README.md']) {
      await copyFile(join(site, 'starter', file), join(folder, file));
    }
    for (const file of starterLessons) {
      await writeFile(join(folder, file), publicExample(await readFile(join(site, 'src/lesson', file), 'utf8')));
    }
    // Make the skill usable outside the framework checkout, with the same
    // examples and reference pages in both downloads.
    const skill = '.agents/skills/kinyo';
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
    for (const file of ['first.tsx', 'bookmark.tsx', 'greeting.tsx', 'settings.tsx', 'swatch.tsx']) {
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
          '](https://github.com/yamiyang/kinyo/blob/main/packages/native/test/'
        )
      );
      skillFiles.push('references/' + file);
    }
    files.push(...skillFiles.map((file) => skill + '/' + file));
    const standalone = 'kinyo-skill.zip';
    await run('zip', ['-Xq', join(temp, standalone), ...skillFiles.map((file) => 'kinyo/' + file)], {
      cwd: join(folder, '.agents/skills'),
    });
    const archive = name + '.zip';
    await run('zip', ['-Xq', archive, ...files.map((file) => name + '/' + file)], { cwd: temp });
    await mkdir(join(site, 'dist'), { recursive: true });
    await copyFile(join(temp, archive), join(temp, 'motmot-starter.zip'));
    for (const file of [archive, standalone, 'motmot-starter.zip']) {
      await copyFile(join(temp, file), join(site, 'dist', file));
      await copyFile(join(temp, file), join(site, file));
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
