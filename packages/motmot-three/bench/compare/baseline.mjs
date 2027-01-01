// Compile a historical core without checking out files over the current worktree.
// The scene, Three.js version, canvas and trial runner stay identical.
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../../../', import.meta.url));
function git(...args) {
  return execFileSync('git', ['-C', repo, ...args], { maxBuffer: 16777216 });
}
export async function previous(ref, compile) {
  const commit = git('rev-parse', '--verify', '--end-of-options', ref + '^{commit}')
    .toString()
    .trim();
  const folder = await mkdtemp(resolve(tmpdir(), 'motmot-before-'));
  try {
    const files = git(
      'ls-tree',
      '-rz',
      '--name-only',
      commit,
      '--',
      'tsconfig.json',
      'tsconfig.build.json',
      'tsconfig.esm.json',
      'src',
      'packages/motmot-three/src'
    )
      .toString()
      .split('\0')
      .filter((s) => s && !s.startsWith('src/app/'));
    const content = execFileSync('git', ['-C', repo, 'cat-file', '--batch'], {
      input: files.map((f) => commit + ':' + f + '\n').join(''),
      maxBuffer: 16777216,
    });
    let start = 0;
    for (const file of files) {
      const pos = content.indexOf(10, start);
      const size = Number(content.toString('ascii', start, pos).split(' ')[2]);
      if (!Number.isSafeInteger(size)) throw Error('Missing historical source ' + file);
      const path = resolve(folder, file);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content.subarray(pos + 1, pos + 1 + size));
      start = pos + size + 2;
    }
    execFileSync(
      process.execPath,
      [
        fileURLToPath(new URL('../../node_modules/typescript/bin/tsc', import.meta.url)),
        '-p',
        resolve(folder, 'tsconfig.esm.json'),
      ],
      { stdio: 'inherit' }
    );
    return { commit, code: await compile('before', false, folder) };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
