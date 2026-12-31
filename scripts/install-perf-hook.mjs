import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

// Preserve users' existing hooks, including global hook managers.
if (!process.env.CI && existsSync(cwd + '.git')) {
  const custom = git('config', '--default', '', '--get', 'core.hooksPath');
  if (custom !== '.githooks') {
    const dir = git('rev-parse', '--path-format=absolute', '--git-common-dir') + '/hooks';
    if (
      custom ||
      (existsSync(dir) && readdirSync(dir).some((name) => !name.endsWith('.sample') && !name.startsWith('.')))
    ) {
      console.warn(
        'Existing Git hooks preserved. Chain .githooks/pre-commit and .githooks/post-commit from their respective hooks.'
      );
    } else {
      git('config', '--local', 'core.hooksPath', '.githooks');
      console.log('Installed the local Motmot performance hook.');
    }
  }
}
