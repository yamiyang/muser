import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

// Preserve users' existing hooks, including global hook managers.
if (!process.env.CI && existsSync(cwd + '.git')) {
  const custom = git('config', '--default', '', '--get', 'core.hooksPath');
  if (custom !== '.githooks') {
    if (custom || existsSync(git('rev-parse', '--absolute-git-dir') + '/hooks/pre-commit')) {
      console.warn('Existing Git hooks preserved. Chain .githooks/pre-commit from your pre-commit hook.');
    } else {
      git('config', '--local', 'core.hooksPath', '.githooks');
      console.log('Installed the local Muser performance hook.');
    }
  }
}
