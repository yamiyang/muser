import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { validate, readHistory, score, snapshot } from '../bench/history.mjs';

const rows = (dom, auto, direct) =>
  [
    { mode: 'dom', medianMs: dom },
    { mode: 'auto', medianMs: auto },
    { mode: 'direct', medianMs: direct },
  ].map((row) => ({ ...row, size: 2400, tiles: 2400 }));

test('the default metric always compares the full grid with the corresponding React DOM run', () => {
  const updates = [...rows(8, 2, 0.01), ...rows(1, 1, 1).map((row) => ({ ...row, tiles: 240 }))];
  assert.equal(score({ updates }), 25);
  assert.throws(() => score({ updates: rows(0, 2, 3) }));
  assert.throws(() => score({ updates: rows(8, 2, 3).slice(1) }));
  assert.throws(() => score({ updates: updates.concat(updates) }));
});
test('historical snapshots use the selected SDK and the same-run baseline', () => {
  const a = { sha256: 'a' },
    b = { sha256: 'b' };
  const old = { mode: 'before', size: 2400, tiles: 2400, medianMs: 4 };
  const data = { scripts: { dom: a, before: b }, summary: { first: [], updates: rows(8, 2, 1).concat(old) } };
  const result = snapshot(data, 'before', { id: 'abcdef0' });
  assert.equal(result.northStar, 50);
  assert.equal(result.summary.updates.length, 2);
  assert.deepEqual(result.scripts, { dom: a, auto: b });
});
test('Pages uses only the recorded history and rejects invalid scores and duplicate ids', () => {
  const data = readHistory();
  assert(data.records.length);
  const published = JSON.parse(readFileSync(new URL('../dist/trends/history.json', import.meta.url)));
  assert.deepEqual(published, data);
  const html = readFileSync(new URL('../dist/trends/index.html', import.meta.url), 'utf8');
  for (const record of data.records) assert(html.includes(record.id));
  const last = data.records.at(-1);
  assert.throws(() => validate({ ...data, records: [...data.records, last] }));
  assert.throws(() => validate({ ...data, records: [{ ...last, northStar: -1 }] }));
});

test('the published SDK version agrees with the benchmark manifest', async () => {
  const sdk = await import('motmot/core');
  const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url)));
  assert.equal(sdk.VERSION, pkg.version);
});

test('a shared FCP link selects first load without changing the default metric', async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const url = new URL('../dist/trends/index.html', import.meta.url);
  await page.goto(url.href + '?metric=fcpMs');
  assert.equal(await page.locator('#metric').inputValue(), 'fcpMs');
  assert.match(await page.locator('#caption').textContent(), /首屏 FCP/);
  assert.match(await page.locator('#scope').textContent(), /首次加载/);
  for (const query of ['', '?metric=unknown']) {
    await page.goto(url.href + query);
    assert.equal(await page.locator('#metric').inputValue(), 'ratio');
  }
});
