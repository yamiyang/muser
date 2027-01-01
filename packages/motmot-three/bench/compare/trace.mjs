// Diagnostics live only in the benchmark bundle. The counter build runs in
// pixel audits only. The clock build has no timestamps inside entity loops.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { SourceMap } from 'node:module';
import assert from 'node:assert/strict';
import { compile } from './build.mjs';

export const intervalUs = 75;
const handClock = {
  'bench/compare/fleet.js': [['writeVaried(t);', 'manual']],
};
const clock = {
  'dist/esm/render/view.js': [
    ['const leaves = this.queue?.entries && this.takeLeaves();', 'queue'],
    ['View.dispatchLeaves(leaves);', 'refresh'],
  ],
  'src/batches.ts': [
    ['incremental = this.retain(changes, scene, camera, force, dirty);', 'retain'],
    ['for (const batch of this.edits) updatedInstances += batch.commit(this.compiled > 0);', 'copy'],
    ['if (this.executeRun(changes, scene, camera)) {', 'run'],
  ],
};
const counts = {
  'dist/esm/render/view.js': [
    ['this.dirty = true;', 'notifications'],
    ['entries.push(this);', 'directQueued'],
    ['queue.prefix = prefix + 1;', 'reusedSlots'],
    ['active = row;', 'loopEntered'],
    ['static refreshLeaf(host, route, pass, index) {', 'directLeaves'],
    ['stream.changes.push(route.target);', 'changedGroups'],
    ['route.run(route.inputs, pass, index, route.target);', 'compiledEffects'],
    ['takeLeaves() {', 'directPasses'],
    ['const keys = this.state.write(patch);', 'patches'],
    ['(this.component ?? this.layers[0]).dirty = true;', 'directDirty'],
    ['queue.push(view);', 'enqueued'],
    ['if (verified && verified === item.composedIn) {', 'siblingHits'],
    ['static refreshComponent(host) {', 'refreshes'],
    ['drawLeaf(layer) {', 'leaves'],
    ['commitDirect() {', 'dispatches'],
  ],
  'dist/esm/store/reactivity.js': [
    ['result = render(props);', 'callbacks'],
    ['pass.executed++;', 'programRows'],
    ['pass.transforms++;', 'transforms'],
    ['pass.packed++;', 'packedRows'],
    ['owner.version++;', 'writes'],
    ['pass.loopRows++;', 'loopRows'],
    ['return this.#numbers ? this.#numbers[this.#slot] : this.#value;', 'signalReads', true],
    ['spare = draft;', 'reused'],
  ],
  'dist/esm/render/frames.js': [
    ['request() {', 'requests'],
    ['this.handle = requestAnimationFrame(() => this.commit(false));', 'scheduled'],
    ['this.result = new Promise((resolve, reject) => {', 'promises'],
  ],
  'dist/esm/render/inputs.js': [
    ['get(target, key) {', 'reads'],
    ['add(key) {', 'tracked'],
  ],
  'src/components.ts': [
    ['changes.push(group);', 'genericGroups'],
    ['const result: unknown = task();', 'rendererCalls'],
  ],
  'src/batches.ts': [
    ['if (offset < 0) return true;', 'parents'],
    ['const changed = batch.stage(start + i, mesh.matrixWorld);', 'staged'],
    ['if (batch.stage(start + i, node.matrixWorld)) {', 'virtualStaged', true],
    ['private contains(mesh: Mesh) {', 'visibility'],
    ['return mesh.intersectsFrustum(this.frustum);', 'frustumTests', true],
    ['changed += end - start;', 'ranges'],
  ],
};

function instrument(probes) {
  const pending = new Set(Object.keys(probes));
  return {
    name: 'fleet-trace',
    setup(build) {
      build.onLoad({ filter: /\.[jt]s$/ }, async ({ path }) => {
        const file = [...pending].find((suffix) => path.replaceAll('\\', '/').endsWith('/' + suffix));
        if (!file) return;
        pending.delete(file);
        let contents = await readFile(path, 'utf8');
        for (const [anchor, field, before] of probes[file]) {
          // Fail loudly on a changed compiler output or ambiguous anchor.
          assert.equal(contents.split(anchor).length, 2, file + ' / ' + field);
          const slot = 'globalThis.__fleet.' + field;
          const increment = slot + '++;';
          let replacement =
            probes === counts
              ? before
                ? increment + anchor
                : anchor + increment
              : slot + '=performance.now();' + anchor + slot + '=performance.now()-' + slot + ';';
          if (field === 'refresh' || field === 'compiledEffects' || field === 'programRows')
            replacement = '{' + replacement + '}';
          // Time even a rejected run, keeping the original fallback branch.
          if (field === 'run')
            replacement =
              slot +
              '=performance.now();const runOK=this.executeRun(changes, scene, camera);' +
              slot +
              '=performance.now()-' +
              slot +
              ';if (runOK) {';
          contents = contents.replace(anchor, replacement);
        }
        return { contents, loader: path.endsWith('.ts') ? 'ts' : 'js' };
      });
      build.onEnd(() => assert.equal(pending.size, 0, 'Missing trace modules ' + [...pending]));
    },
  };
}

export function fields(mode) {
  const probes = { clock, counts, handClock }[mode] ?? {};
  return Object.values(probes)
    .flat()
    .map(([, field]) => field);
}

export async function prepare(sources, out, entry = 'motmot') {
  for (const [mode, probes] of Object.entries({ clock, counts }))
    sources[mode] = await compile(entry, mode === 'clock', undefined, { plugins: [instrument(probes)] });
  sources.handClock = await compile('motmot-hand', true, undefined, { plugins: [instrument(handClock)] });
  let map;
  const clean = await compile(entry, false, undefined, { map: (m) => (map = m) });
  assert.equal(sources.motmot === clean, true, 'Source map changed production code');
  const directory = out + '.cpu';
  await mkdir(directory, { recursive: true });
  await writeFile(directory + '/arena.js.map', JSON.stringify(map));
  await writeFile(directory + '/arena.js', clean);
  return { directory, map: new SourceMap(map) };
}

// Profile only independent rotation, after warmup, in separate pages. Keep the
// original production script intact. Drop rAF waits, readPixels and GC outside
// the synchronous step stack. Sample shares are estimates, not stopwatch times.
export async function sampler(page, target, round) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: intervalUs });
  await page.exposeFunction('startFleetProfile', () => cdp.send('Profiler.start'));
  return async () => {
    const { profile } = await cdp.send('Profiler.stop');
    await cdp.detach();
    await writeFile(target.directory + '/' + round + '.cpuprofile', JSON.stringify(profile));
    return hotspots(profile, target.map);
  };
}

function hotspots(profile, map) {
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const hits = {};
  let total = 0;
  function walk(id, inStep, scriptId) {
    const { callFrame: f, hitCount, children } = byId.get(id);
    const loc =
      f.lineNumber < 0 || (inStep && scriptId !== f.scriptId)
        ? {}
        : map.findEntry(f.lineNumber, f.columnNumber);
    const file = loc.originalSource;
    if (file === 'bench/compare/fleet.js' && f.functionName === 'step') {
      inStep = true;
      scriptId = f.scriptId;
    }
    if (inStep && hitCount) {
      const key =
        (file || '(native)') + ':' + ((loc.originalLine ?? -1) + 1) + ' ' + (f.functionName || '<anonymous>');
      hits[key] = (hits[key] ?? 0) + hitCount;
      total += hitCount;
    }
    for (const child of children ?? []) walk(child, inStep, scriptId);
  }
  walk(profile.nodes[0].id, false);
  assert(total > 0, 'No JS samples in fleet.step');
  return { total, hits };
}

// Each row is a partition of one observation. Quantiles of a sum are
// computed from paired observations, never by adding percentiles.
function partition(s) {
  const { probes: p, submit, input, draw } = s;
  const stages =
    'manual' in p
      ? { manual: p.manual, draw }
      : { input, queue: p.queue, refresh: p.refresh, run: p.run, copy: p.copy, draw };
  const rest = submit - Object.values(stages).reduce((a, b) => a + b, 0);
  assert(rest > -1e-6 && Object.values(stages).every((x) => x >= 0), 'Overlapping trace intervals');
  return { ...stages, rest: Math.max(0, rest) };
}

export function summarize(report, quantiles) {
  const samples = (mode) =>
    report.raw
      .filter((r) => r.mode === mode)
      .flatMap((r) => r.samples.filter((s) => s.phase === 'variedWheels'));
  const result = report.trace;
  for (const mode of ['clock', 'handClock']) {
    const rows = samples(mode);
    assert.equal(rows.length, report.rounds * report.frames);
    const parts = rows.map(partition);
    const total = rows.reduce((sum, s) => sum + s.submit, 0);
    const stats = (result[mode] = {});
    for (const key of Object.keys(parts[0])) {
      const xs = parts.map((row) => row[key]);
      const share = xs.reduce((a, b) => a + b, 0) / total;
      const { median, p95 } = (stats[key] = { ...quantiles(xs), share });
      console.log(
        '[trace]',
        mode,
        key,
        'p50',
        median.toFixed(3),
        'p95',
        p95.toFixed(3),
        'ms',
        (100 * share).toFixed(1) + '%'
      );
    }
    if (mode === 'clock') {
      const logical = rows.map((s) => s.input + s.commit);
      result.beforeBatch = quantiles(logical);
      result.under2 = logical.filter((x) => x < 2).length;
      result.compiledFrames = rows.filter((s) => s.compiledInstances === 4000).length;
      result.fusedFrames = rows.filter((s) => s.fusedInstances === 4000).length;
      console.log(
        '[trace] input+commit',
        result.beforeBatch.median.toFixed(3),
        'ms, compiled',
        result.compiledFrames,
        '/',
        rows.length,
        'fused',
        result.fusedFrames,
        '/',
        rows.length
      );
    }
  }
  const audit = report.audit.fleet.counts.filter((s) => s.phase === 'variedWheels');
  result.counts = {};
  for (const field of fields('counts')) {
    const ns = audit.map((s) => s.probes[field]);
    assert(ns.every(Number.isSafeInteger));
    result.counts[field] = [Math.min(...ns), Math.max(...ns)];
  }
  console.log('[trace] counts range', JSON.stringify(result.counts));
  const hits = {};
  let n = 0;
  for (const { total, hits: h } of result.cpu) {
    for (const [key, value] of Object.entries(h)) hits[key] = (hits[key] ?? 0) + value;
    n += total;
  }
  result.self = Object.entries(hits)
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({ name, count, share: count / n }));
  for (const row of result.self.slice(0, 12))
    console.log('[cpu]', row.count + '/' + n, (100 * row.share).toFixed(1) + '%', row.name);
}
