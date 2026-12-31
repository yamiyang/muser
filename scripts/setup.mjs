import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const root = fileURLToPath(new URL('../', import.meta.url));
const npm = (dir, ...args) =>
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd: root + dir,
    stdio: 'inherit',
  });

const modules = ['packages/motmot-text', 'packages/motmot-ui', 'packages/motmot-table'];
modules.push('packages/motmot-layout');
const react = 'packages/motmot-react';
const vite = 'packages/vite-plugin-motmot';
const missing = [...modules, react, vite].filter((dir) => !existsSync(root + dir + '/package.json'));
if (missing.length) {
  // Leave initialized modules alone, including local branches under development.
  execFileSync('git', ['submodule', 'update', '--init', '--recursive', '--', ...missing], {
    cwd: root,
    stdio: 'inherit',
  });
}
npm('.', 'ci');
npm('.', 'run', 'build:core');
// Compile text before its consumers with the shared TypeScript compiler.
npm('packages', 'ci');
for (const dir of modules) npm(dir, 'run', 'build');
// The React adapter has its own pinned reconciler and TypeScript toolchain.
npm(react, 'ci');
npm(react, 'run', 'build');
npm(vite, 'ci');
npm('packages/native', 'ci');
npm('packages/native', 'run', 'build');
for (const dir of ['packages/motmot-three', 'examples/react', 'site', 'lab']) {
  npm(dir, 'ci');
  npm(dir, 'run', 'build');
}
npm('.', 'run', 'test:visual:setup');

// Install only after the compiler, workspace packages and Chromium are ready.
await import('./install-perf-hook.mjs');
