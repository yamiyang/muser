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
const missing = modules.filter((dir) => !existsSync(root + dir + '/package.json'));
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
for (const dir of ['site', 'lab']) {
  npm(dir, 'ci');
  npm(dir, 'run', 'build');
}
npm('.', 'run', 'test:visual:setup');
