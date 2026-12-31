import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const example = 'examples/react';
const text = 'packages/motmot-text';

function git(cwd, env, ...args) {
  return execFileSync('git', args, { cwd, env, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
}

// Materialize a frozen tree, even with a sparse checkout. Git for Windows
// expects forward slashes and checkout-index requires the trailing slash.
function checkout(repo, env, tree, dest, index) {
  const scratch = { ...env, GIT_INDEX_FILE: index };
  git(repo, scratch, 'read-tree', '--no-sparse-checkout', tree);
  const prefix = dest.split(sep).join('/') + '/';
  git(repo, scratch, 'checkout-index', '--all', '--prefix=' + prefix);
}

function snapshot(cwd, temp) {
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0' };
  // A partial commit can give its hook an alternate index. Even write-tree
  // may refresh cache entries, so run it against a private copy.
  const index = join(temp, 'index');
  copyFileSync(resolve(root, git(root, env, 'rev-parse', '--git-path', 'index').trimEnd()), index);
  const tree = git(root, { ...env, GIT_INDEX_FILE: index }, 'write-tree').trim();
  checkout(root, env, tree, cwd, join(temp, 'checkout-index'));

  // A hook inherits the superproject's Git environment. Submodules need
  // their own repositories, including when the outer index is temporary.
  const childEnv = { ...env };
  for (const key of git(root, env, 'rev-parse', '--local-env-vars').trim().split(/\s+/)) delete childEnv[key];
  const entries = git(root, env, 'ls-tree', '-rz', tree).split('\0');
  for (const entry of entries) {
    if (!entry.startsWith('160000 ')) continue;
    const tab = entry.indexOf('\t');
    const commit = entry.slice(0, tab).split(' ')[2];
    const path = entry.slice(tab + 1);
    // Only motmot-text participates in the timed build. Ignore unrelated
    // submodules and always read the staged gitlink, never the worktree.
    if (path !== text) continue;
    const repo = join(root, path);
    if (!existsSync(join(repo, '.git'))) throw Error('Missing submodule ' + path + '. Run npm run setup.');
    checkout(repo, childEnv, commit, join(cwd, path), join(temp, commit + '.index'));
  }
  return tree;
}

// Reuse installed tools offline. Never link an entire node_modules tree:
// npm's local file: links would route the benchmark back to the working copy.
function installed(cwd, dir, name) {
  const pkg = join(root, dir, 'node_modules', name);
  const lock = JSON.parse(readFileSync(join(cwd, dir, 'package-lock.json'), 'utf8'));
  const expected = lock.packages['node_modules/' + name]?.version;
  const manifest = join(pkg, 'package.json');
  if (!expected || !existsSync(manifest) || JSON.parse(readFileSync(manifest, 'utf8')).version !== expected)
    throw Error('Missing or mismatched ' + name + ' in ' + (dir || '.') + '. Run npm run setup.');
  return pkg;
}

function prepare(cwd) {
  function build(dir, tools, project) {
    const compiler = join(installed(cwd, tools, 'typescript'), 'bin', 'tsc');
    execFileSync(process.execPath, [compiler, '-p', project], { cwd: join(cwd, dir), stdio: 'inherit' });
  }
  build('', '', 'tsconfig.build.json');
  if (existsSync(join(cwd, 'tsconfig.esm.json'))) build('', '', 'tsconfig.esm.json');
  build(text, 'packages', 'tsconfig.json');

  const modules = join(cwd, example, 'node_modules');
  mkdirSync(modules);
  const link = (name, target) => symlinkSync(target, join(modules, name), 'junction');
  for (const name of ['esbuild', 'playwright', 'playwright-core', 'react', 'react-dom', 'scheduler'])
    link(name, installed(cwd, example, name));
  const require = createRequire(join(cwd, example, 'bench', 'trends.mjs'));
  for (const [name, dir] of [
    ['motmot', cwd],
    ['motmot-text', join(cwd, text)],
  ]) {
    link(name, dir);
    if (realpathSync(require.resolve(name === 'motmot' ? 'motmot/core' : name)) !== realpathSync(join(dir, 'dist', 'index.js')))
      throw Error('Expected the staged build of ' + name);
  }
}

/** Run the benchmark on the index as it stood before recording the result. */
export async function withStaged(callback) {
  const temp = mkdtempSync(join(realpathSync(tmpdir()), 'motmot-bench-'));
  try {
    const cwd = join(temp, 'tree');
    mkdirSync(cwd);
    const tree = snapshot(cwd, temp);
    prepare(cwd);
    return await callback({ cwd, tree });
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
  }
}
