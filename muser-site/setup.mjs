import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const npm = (cwd, ...args) =>
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
    cwd: fileURLToPath(new URL(cwd, import.meta.url)),
    stdio: 'inherit',
  });
for (const repo of ['../muser', '../muser-ui', '../muser-table', '.']) {
  npm(repo, 'ci');
  npm(repo, 'run', 'build');
}
npm('../muser', 'run', 'test:visual:setup');
