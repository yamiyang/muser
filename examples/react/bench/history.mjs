import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const path = 'examples/react/bench/history.json';
export const root = fileURLToPath(new URL('../../../', import.meta.url));
export const metric = 'grid-2400/full/median-submit-ms-vs-react-dom-percent/v1';
export const git = (...args) =>
  execFileSync('git', args, {
    cwd: root,
    maxBuffer: 64 * 1024 * 1024,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

export function score(summary) {
  const full = summary.updates.filter((row) => row.size === 2400 && row.tiles === 2400);
  function read(mode) {
    const matches = full.filter((row) => row.mode === mode);
    assert.equal(matches.length, 1, 'Expected one full-grid result for ' + mode);
    const value = matches[0].medianMs;
    assert(Number.isFinite(value) && value > 0, 'Missing full-grid median for ' + mode);
    return value;
  }
  return +((100 * read('auto')) / read('dom')).toFixed(4);
}

// Keep the ledger small. Only values that were measured together can form
// a record. In particular, never divide by a DOM time from a different run.
export function snapshot(run, mode, metadata) {
  const { cpu, browser, react, graphics, rounds, firstRounds, warmup, steps, recordedAt } = run;
  const select = (rows) =>
    rows
      .filter((row) => row.mode === 'dom' || row.mode === mode || (mode === 'auto' && row.mode === 'direct'))
      .map((row) => ({ ...row, mode: row.mode === mode ? 'auto' : row.mode }));
  const summary = { first: select(run.summary.first), updates: select(run.summary.updates) };
  const scripts = { dom: run.scripts.dom, auto: run.scripts[mode] };
  assert(scripts.auto?.sha256 && scripts.dom?.sha256, 'Missing renderer build hashes');
  const northStar = score(summary);
  return {
    ...metadata,
    recordedAt,
    cpu,
    browser,
    react,
    graphics,
    rounds,
    firstRounds,
    warmup,
    steps,
    northStar,
    scripts,
    summary,
  };
}

export function validate(data) {
  assert.equal(data.schema, 2);
  assert.equal(data.metric, metric);
  const seen = new Set();
  for (const record of data.records) {
    assert(/^[0-9a-f]{7,40}$/.test(record.id) && !seen.has(record.id), 'Duplicate or invalid snapshot id');
    seen.add(record.id);
    assert(record.version && Number.isFinite(Date.parse(record.recordedAt)));
    assert.equal(record.northStar, score(record.summary));
    if (record.commit) assert(/^[0-9a-f]{40}$/.test(record.commit));
  }
  return data;
}

// Git assigns the commit SHA after pre-commit. Resolve an outstanding tree
// on the next write or at build time, without amending the measured commit.
export function resolveHistory(data) {
  validate(data);
  for (const row of data.records) {
    if (row.commit || !row.tree) continue;
    try {
      const match = git(
        'log',
        '-1',
        '--format=%H%n%cs%n%s',
        '-S',
        '"id": "' + row.id + '"',
        'HEAD',
        '--',
        path
      );
      if (!match) continue;
      const [commit, date, subject] = match.split('\n');
      if (!JSON.parse(git('show', commit + ':' + path)).records.some((r) => r.tree === row.tree)) continue;
      Object.assign(row, { commit, date, subject });
    } catch {
      // Source archives and shallow checkouts can lack the originating object.
    }
  }
  return data;
}

export function readHistory() {
  return resolveHistory(JSON.parse(readFileSync(root + path, 'utf8')));
}
