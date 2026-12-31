import { closeSync, copyFileSync, existsSync, openSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { git, path, root } from '../examples/react/bench/history.mjs';

// Git commits the temporary index for --only, but restores the real one
// without pre-commit's generated blob. Only reconcile this exact transaction.
function sync({ previous, tree, blob, raw }) {
  if (
    git('rev-parse', 'HEAD^{tree}') !== tree ||
    git('ls-tree', 'HEAD', '--', path) !== '100644 blob ' + blob + '\t' + path ||
    git('hash-object', '--no-filters', '--', path) !== raw
  )
    return false;

  // Check and update the same locked index. Another git add must never
  // slip between the comparison and the write. Leave the worktree alone.
  const index = resolve(root, git('rev-parse', '--git-path', 'index'));
  const lock = index + '.lock';
  let published = false;
  closeSync(openSync(lock, 'wx'));
  try {
    copyFileSync(index, lock);
    process.env.GIT_INDEX_FILE = lock;
    if (!previous.startsWith('H 100644 ') || git('ls-files', '-sv', '--', path) !== previous) return false;
    git('update-index', '--cacheinfo', '100644,' + blob + ',' + path);
    renameSync(lock, index);
    published = true;
    return true;
  } finally {
    if (!published) rmSync(lock);
  }
}

try {
  const marker = join(git('rev-parse', '--absolute-git-dir'), 'motmot-partial-history.json');
  if (existsSync(marker)) {
    const state = readFileSync(marker, 'utf8');
    rmSync(marker);
    if (!sync(JSON.parse(state))) console.warn('Motmot preserved pending changes. Check git status -- ' + path);
  }
} catch {
  // The commit already succeeded. Do not retry a write or emit a stack trace.
  console.warn('Motmot could not sync performance history. Check git status -- ' + path);
}
