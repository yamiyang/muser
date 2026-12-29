import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';

const npm = (path, ...args) =>
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd: fileURLToPath(new URL(path + '/', import.meta.url)),
    stdio: 'inherit',
  });

const dirs = ['..', '../../muser-ui', '../../muser-table', '../site', '../lab'];
for (const dir of dirs) {
  if (!existsSync(new URL(dir + '/package.json', import.meta.url))) {
    throw new Error('Clone muser, muser-ui and muser-table as siblings before running npm run setup.');
  }
}
for (const dir of dirs) {
  npm(dir, 'ci');
  npm(dir, 'run', 'build');
}
npm('..', 'run', 'test:visual:setup');
