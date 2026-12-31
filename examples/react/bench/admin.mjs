// Production pages, separate browser contexts, no readbacks in the timed region.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { arch, cpus, platform } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';

const actions = {
  overview: ['range:7', 'range:30', 'open:0', 'close'],
  orders: [
    'filter:pending',
    'sort:amount',
    'scroll:8',
    'open:0',
    'close',
    'scroll:-8',
    'sort:amount',
    'filter:all',
  ],
  inventory: [
    'filter:low',
    'sort:stock',
    'scroll:8',
    'open:0',
    'close',
    'scroll:-8',
    'sort:stock',
    'filter:all',
  ],
};
const { values } = parseArgs({
  options: {
    rounds: { type: 'string', default: '6' },
    steps: { type: 'string', default: '6' },
    warmup: { type: 'string', default: '1' },
    dist: { type: 'string', default: 'dist' },
    baseline: { type: 'string' },
    dpr: { type: 'string', default: '1' },
    out: { type: 'string' },
    page: { type: 'string' },
    scroll: { type: 'boolean' },
  },
});
function positive(key) {
  const n = Number(values[key]);
  if (!Number.isInteger(n) || n < 1 || n > 100)
    throw new RangeError('--' + key + ' must be an integer from 1 to 100');
  return n;
}
const rounds = positive('rounds'),
  steps = positive('steps'),
  warmup = positive('warmup');
if (values.scroll) {
  // One newly exposed row per commit, with no wraparound or revisited rows.
  if (values.page === 'overview') throw new Error('--scroll requires an order or stock table');
  delete actions.overview;
  actions.orders = actions.inventory = ['scroll:1'];
}
const pages = values.page ? [values.page] : Object.keys(actions);
if (!Object.hasOwn(actions, pages[0])) throw new Error('--page must be overview, orders or inventory');
const dpr = positive('dpr');
if (dpr > 2) throw new RangeError('--dpr must be 1 or 2');
const viewport = { width: 1440, height: 900 };
const modes = values.baseline === undefined ? ['dom', 'motmot'] : ['baseline', 'motmot'];
const ms = (n) => Number(n.toFixed(3));

// Preload build outputs once so the first browser does not pay a filesystem
// or compression warmup. Only immutable local build assets are served.
async function serve(dist) {
  const dir = join(dist, 'admin');
  const files = new Map();
  for (const name of await readdir(dir)) {
    if (!/\.(js|html)$/.test(name)) continue;
    const body = gzipSync(await readFile(join(dir, name)), { level: 6 });
    files.set('/admin/' + name, {
      body,
      headers: {
        'Content-Type': name.endsWith('.js') ? 'text/javascript' : 'text/html',
        'Content-Length': body.length,
        'Cache-Control': 'public, max-age=3600',
        'Content-Encoding': 'gzip',
      },
    });
  }
  assert(files.has('/admin/motmot.html'), 'Missing Motmot build in ' + dir);
  if (values.baseline === undefined) assert(files.has('/admin/dom.html'), 'Missing DOM build in ' + dir);
  const server = createServer((req, res) => {
    const file = files.get(req.url.split('?')[0]);
    if (!file) return res.writeHead(404).end();
    res.writeHead(200, file.headers).end(file.body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, origin: 'http://127.0.0.1:' + server.address().port };
}

// Runs entirely inside the page. Start at most one transaction at a time.
// The next animation frame posts a task after Chromium's rendering opportunity.
// The browser can perform style, layout and painting before this task starts.
// It cannot observe physical presentation or completion of GPU rasterization.
function instrument() {
  const channel = new MessageChannel();
  function nextCommit() {
    return new Promise((resolve) => {
      window.addEventListener(
        'admin:commit',
        () => {
          const commit = performance.now();
          channel.port1.onmessage = () => resolve({ commit, frame: performance.now() });
          requestAnimationFrame(() => channel.port2.postMessage(0));
        },
        { once: true }
      );
    });
  }
  const fcp = new Promise((resolve) => {
    const observer = new PerformanceObserver((list) => {
      const entry = list.getEntriesByName('first-contentful-paint')[0];
      if (entry) {
        observer.disconnect();
        resolve(entry.startTime);
      }
    });
    observer.observe({ type: 'paint', buffered: true });
  });
  const first = Promise.all([nextCommit(), fcp]).then(([{ frame }, fcpMs]) => {
    const entryMs = performance.getEntriesByName('admin:entry', 'mark')[0].startTime;
    const commitMs = performance.getEntriesByName('admin:commit', 'mark')[0].startTime;
    if (window.admin.revision !== 1 || commitMs < entryMs || frame < commitMs)
      throw new Error('Invalid first commit');
    return { entryMs, commitMs, startupMs: commitMs - entryMs, fcpMs, frameMs: Math.max(frame, fcpMs) };
  });
  async function run(ids, count, check) {
    const samples = [];
    const states = check ? [window.admin.snapshot()] : [];
    for (let cycle = 0; cycle < count; cycle++) {
      for (const action of ids) {
        const before = window.admin.revision;
        const ready = nextCommit();
        const start = performance.now();
        window.admin.act(action);
        const { commit, frame } = await ready;
        if (window.admin.revision !== before + 1) throw new Error('Unexpected commit count for ' + action);
        samples.push({ action, commitMs: commit - start, frameMs: frame - start });
        if (check && cycle === 0) states.push(window.admin.snapshot());
      }
    }
    return { samples, states };
  }
  window.adminTrial = { first, run };
}

async function metrics(session) {
  const { metrics } = await session.send('Performance.getMetrics');
  return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
}
function work(start, end, n = 1) {
  function delta(name) {
    const elapsed = end[name] - start[name];
    assert(elapsed >= 0, 'Invalid CDP delta for ' + name);
    return ms((1000 * elapsed) / n);
  }
  return {
    taskMs: delta('TaskDuration'),
    scriptMs: delta('ScriptDuration'),
    layoutMs: delta('LayoutDuration'),
    styleMs: delta('RecalcStyleDuration'),
    compileMs: delta('V8CompileDuration'),
  };
}
async function measure(page, url, ids) {
  await page.addInitScript(instrument);
  const session = await page.context().newCDPSession(page);
  await session.send('Performance.enable');
  const navigation = await metrics(session);
  await page.goto(url);
  // Avoid initializing Playwright's script helpers in the first screen sample.
  const result = await session.send('Runtime.evaluate', {
    expression: 'window.adminTrial.first',
    awaitPromise: true,
    returnByValue: true,
  });
  const loaded = await metrics(session);
  if (result.exceptionDetails) throw new Error(result.result.description);
  const first = result.result.value;
  for (const key of Object.keys(first)) first[key] = ms(first[key]);
  Object.assign(first, work(navigation, loaded));
  const resources = await page.evaluate(() => {
    const entries = [
      ...performance.getEntriesByType('navigation'),
      ...performance.getEntriesByType('resource'),
    ];
    return entries
      .filter((e) => e.transferSize > 0)
      .map((e) => ({
        path: new URL(e.name).pathname,
        bytes: e.decodedBodySize,
        gzipBytes: e.encodedBodySize,
      }));
  });
  const js = resources.filter((r) => r.path.endsWith('.js'));
  assert(js.length > 0, 'Expected production JS assets');
  const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);
  first.jsBytes = sum(js, 'bytes');
  first.gzipJSBytes = sum(js, 'gzipBytes');
  first.encodedBytes = sum(resources, 'gzipBytes');
  const { states } = await page.evaluate(({ ids, warmup }) => window.adminTrial.run(ids, warmup, true), {
    ids,
    warmup,
  });
  for (let i = 0; i < ids.length; i++)
    assert.notDeepStrictEqual(states[i], states[i + 1], 'Unchanged business state for ' + ids[i]);
  const start = await metrics(session);
  await page.evaluate(
    async ({ ids, steps }) => {
      const { samples } = await window.adminTrial.run(ids, steps, false);
      window.adminTrial.samples = samples;
    },
    { ids, steps }
  );
  const end = await metrics(session);
  // Serializing the full sample set happens after both task counters.
  const samples = await page.evaluate(() => window.adminTrial.samples);
  const updates = work(start, end, samples.length);
  states.push(await page.evaluate(() => window.admin.snapshot()));
  if (values.scroll) assert.equal(states.at(-1).offset, warmup + steps);
  assert.equal(samples.length, steps * ids.length);
  return {
    first,
    updates,
    resources,
    samples: samples.map(({ action, commitMs, frameMs }) => ({
      action,
      commitMs: ms(commitMs),
      frameMs: ms(frameMs),
    })),
    states,
  };
}
async function trial(browser, url, ids) {
  const page = await browser.newPage({
    viewport,
    deviceScaleFactor: dpr,
    locale: 'zh-CN',
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
    colorScheme: 'light',
    serviceWorkers: 'block',
  });
  let timer;
  try {
    const failure = new Promise((_, reject) => {
      page.on('pageerror', reject);
      page.on('response', (response) => {
        if (!response.ok()) reject(new Error(response.status() + ' ' + response.url()));
      });
      timer = setTimeout(
        () => reject(new Error('Missing paint or commit at ' + url)),
        30_000 + (warmup + steps) * ids.length * 200
      );
    });
    return await Promise.race([measure(page, url, ids), failure]);
  } finally {
    clearTimeout(timer);
    await page.close();
  }
}
function distribution(rows) {
  return Object.fromEntries(
    Object.keys(rows[0])
      .filter((k) => typeof rows[0][k] === 'number')
      .map((key) => {
        const values = rows.map((r) => r[key]).sort((a, b) => a - b);
        const n = values.length;
        const p50 = ms((values[Math.floor(n / 2)] + values[Math.floor((n - 1) / 2)]) / 2);
        return [key, { p50, p95: values[Math.ceil(n * 0.95) - 1], n }];
      })
  );
}
function summarize(trials) {
  return pages.flatMap((page) =>
    modes.map((mode) => {
      const selected = trials.filter((r) => r.page === page && r.mode === mode);
      const samples = selected.flatMap((r) => r.samples);
      return {
        page,
        mode,
        first: distribution(selected.map((r) => r.first)),
        updates: distribution(selected.map((r) => r.updates)),
        actions: Object.fromEntries(
          [...new Set(actions[page])].map((id) => [id, distribution(samples.filter((s) => s.action === id))])
        ),
      };
    })
  );
}

const { server, origin } = await serve(resolve(values.dist));
let browser, baseline;
try {
  if (values.baseline !== undefined) baseline = await serve(resolve(values.baseline));
  const entries = {
    dom: origin + '/admin/dom.html',
    motmot: origin + '/admin/motmot.html',
    baseline: baseline && baseline.origin + '/admin/motmot.html',
  };
  browser = await chromium.launch();
  const meta = {
    rounds,
    steps,
    warmup,
    scroll: !!values.scroll,
    viewport,
    dpr,
    browser: browser.version(),
    platform: platform(),
    arch: arch(),
    cpu: cpus()[0]?.model,
    node: process.version,
  };
  const trials = [];
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < pages.length; i++) {
      const index = (i + r) % pages.length;
      const page = pages[index];
      let expected;
      for (let j = 0; j < modes.length; j++) {
        const mode = modes[(r + index + j) % 2];
        const url = entries[mode] + '?page=' + page;
        const { states, ...data } = await trial(browser, url, actions[page]);
        if (expected) assert.deepStrictEqual(states, expected, 'Different business state on ' + page);
        else expected = states;
        trials.push({ page, mode, round: r + 1, order: j + 1, ...data });
      }
    }
    console.log('Completed round %d of %d', r + 1, rounds);
  }
  const summary = summarize(trials);
  console.table(
    summary.map(({ page, mode, first, updates }) => ({
      page,
      mode,
      'FCP ms': first.fcpMs.p50,
      'first frame* ms': first.frameMs.p50,
      'startup ms': first.startupMs.p50,
      'load main ms': first.taskMs.p50,
      'main ms/update': updates.taskMs.p50,
      'JS gzip KiB': ms(first.gzipJSBytes.p50 / 1024),
    }))
  );
  console.log('Medians. *Frame proxy includes a post-commit rendering opportunity. See bench/admin.md.');
  if (values.out) {
    const path = resolve(values.out);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify({ meta, actions, summary, trials }, null, 2) + '\n');
  }
} finally {
  await browser?.close();
  baseline?.server.close();
  server.close();
}
