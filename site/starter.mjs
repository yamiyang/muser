import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packRelease } from '../scripts/pack-release.mjs';
import { promisify } from 'node:util';

const run = promisify(execFile);
const site = fileURLToPath(new URL('./', import.meta.url));
const name = 'kinyo-starter';
const lesson = ['curve.ts', 'demo.tsx', 'plain.ts', 'main.tsx', 'main.ts'];

const publicImports = {
  motmot: '@kinyo/ui',
  'motmot/core': '@kinyo/ui/core',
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
    const project = JSON.parse(await readFile(join(site, 'starter/package.json'), 'utf8'));
    const dependency = 'vendor/' + packed.filename;
    project.dependencies = { [packed.name]: 'file:./' + dependency };
    const files = ['package.json', 'tsconfig.json', 'index.html', 'README.md', ...lesson, dependency];
    await writeFile(join(folder, 'package.json'), JSON.stringify(project, null, 2) + '\n');
    for (const file of ['tsconfig.json', 'index.html', 'README.md']) {
      await copyFile(join(site, 'starter', file), join(folder, file));
    }
    for (const file of lesson) {
      await writeFile(join(folder, file), publicExample(await readFile(join(site, 'src/lesson', file), 'utf8')));
    }
    const archive = name + '.zip';
    await run('zip', ['-Xq', archive, ...files.map((file) => name + '/' + file)], { cwd: temp });
    await mkdir(join(site, 'dist'), { recursive: true });
    await copyFile(join(temp, archive), join(site, 'dist', archive));
    await copyFile(join(temp, archive), join(site, archive));
    // Keep existing download links working.
    await copyFile(join(temp, archive), join(site, 'dist', 'motmot-starter.zip'));
    await copyFile(join(temp, archive), join(site, 'motmot-starter.zip'));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
