import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const root = fileURLToPath(new URL('../', import.meta.url));
const npm = (dir, ...args) =>
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd: root + dir,
    stdio: 'inherit',
  });

const modules = ['packages/muser-text', 'packages/muser-ui', 'packages/muser-table'];
modules.push('packages/muser-layout');
const react = 'packages/muser-react';
const vite = 'packages/vite-plugin-muser';
const missing = [...modules, react, vite].filter((dir) => !existsSync(root + dir + '/package.json'));
if (missing.length) {
  // Leave initialized modules alone, including local branches under development.
  execFileSync('git', ['submodule', 'update', '--init', '--recursive', '--', ...missing], {
    cwd: root,
    stdio: 'inherit',
  });
}
npm('.', 'ci');
npm('.', 'run', 'build');
// Compile text before its consumers with the shared TypeScript compiler.
npm('packages', 'ci');
for (const dir of modules) npm(dir, 'run', 'build');
// The React adapter has its own pinned reconciler and TypeScript toolchain.
npm(react, 'ci');
npm(react, 'run', 'build');
npm(vite, 'ci');
npm('packages/muser-app', 'ci');
npm('packages/muser-app', 'run', 'build');
for (const dir of ['packages/muser-three', 'examples/react', 'site', 'lab']) {
  npm(dir, 'ci');
  npm(dir, 'run', 'build');
}
npm('.', 'run', 'test:visual:setup');

// Install only after the compiler, workspace packages and Chromium are ready.
await import('./install-perf-hook.mjs');
