import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { visibleRows, layout, sortRows, splitTableDataConfig, getTableWidth } from 'motmot-table';

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => browser?.close());

test('100k rows: first, partial and last windows are bounded', () => {
  assert.deepEqual(visibleRows(100000, 400, 50, 0), { start: 0, end: 8, offset: 0 });
  assert.deepEqual(visibleRows(100000, 400, 50, 11), { start: 0, end: 9, offset: 11 });
  assert.deepEqual(visibleRows(100000, 400, 50, 1e7), { start: 99992, end: 100000, offset: 4999600 });
  assert.equal(visibleRows(0, 400, 50, 40).end, 0);
  assert.throws(() => visibleRows(4, 400, 0, 0), RangeError);
});
test('fixed columns clip the scrolling area', () => {
  const columns = { id: { width: 60, fixed: true }, name: { width: 230 }, qty: { width: 70, fixed: 'right' } };
  assert.equal(getTableWidth(columns), 360);
  assert.deepEqual(
    splitTableDataConfig(columns).map((group) => Object.keys(group)),
    [['id'], ['name'], ['qty']]
  );
  assert.deepEqual(
    layout(columns, 250, 80).map((c) => [c.x, c.start, c.end]),
    [
      [0, 0, 60],
      [-20, 60, 180],
      [180, 180, 250],
    ]
  );
});
test('sorting is stable, does not mutate source and resets to original order', () => {
  const input = [{ n: 11 }, { n: 2 }, { n: 11 }, { n: null }];
  const ascending = sortRows(input, { key: 'n', direction: 1 });
  assert.equal(ascending[0], input[1]);
  assert.equal(ascending[1], input[0]);
  assert.equal(ascending[2], input[2]);
  assert.equal(sortRows(input, { key: 'n', direction: -1 })[3].n, null);
  assert.equal(sortRows(input, { key: 'n', direction: 0 }), input);
});
async function open(t, width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 820 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.goto(new URL('./index.html', import.meta.url).href);
  return page;
}
test('real page: scroll to row 100000, filter, toggle, select and export CSV', async (t) => {
  const page = await open(t);
  const row = page.locator('#rows');
  assert.equal(await row.evaluate((c) => c.height), 400);
  await page.locator('.viewport').evaluate((v) => (v.scrollTop = v.scrollHeight));
  await page.waitForFunction(() => document.querySelector('#range').textContent.includes('99,993'));
  await page.locator('#start').click();
  await page.waitForFunction(() => document.querySelector('#range').textContent.startsWith('第 1 '));
  await row.click({ position: { x: 24, y: 25 } });
  assert.equal(await page.locator('#selection').textContent(), '已选 1 项');
  const download = page.waitForEvent('download');
  await page.locator('#save').click();
  const csv = await readFile(await (await download).path(), 'utf8');
  assert.equal(csv.split('\r\n').length, 2);
  assert.ok(csv.includes('SKU-000001'));
  await page.locator('#clear').click();
  await page.locator('#low').click();
  assert.match(await page.locator('#range').textContent(), /19,959/);
  await page.locator('#query').fill('SKU-000001');
  assert.ok(await page.locator('#empty').isVisible());
  await page.locator('#low').click();
  assert.match(await page.locator('#range').textContent(), /共 1 行/);
  await page.locator('#store').selectOption('杭州仓');
  assert.ok(await page.locator('#empty').isVisible());
});
test('header sorting, gallery controls and compact layout', async (t) => {
  const page = await open(t);
  const pixels = (id) => page.locator(id).evaluate((c) => c.toDataURL());
  const first = await pixels('#rows');
  await page.locator('#head').click({ position: { x: 120, y: 20 } });
  await page.locator('#head').click({ position: { x: 120, y: 20 } });
  assert.ok(first !== (await pixels('#rows')));
  await page.locator('#head').click({ position: { x: 120, y: 20 } });
  assert.ok(first === (await pixels('#rows')));
  await page.locator('#galleryTab').click();
  assert.equal(await page.locator('.sample canvas').count(), 6);
  const btn = '.sample:first-of-type canvas';
  const widget = page.locator(btn).first();
  const before = await widget.evaluate((c) => c.toDataURL());
  await widget.click();
  await page.mouse.move(5, 5);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  assert.ok(before !== (await widget.evaluate((c) => c.toDataURL())));
  await page.setViewportSize({ width: 390, height: 800 });
  await page.locator('#tableTab').click();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
test('worker: transfer OffscreenCanvas and read a painted pixel', async (t) => {
  const pack = async (code) =>
    (await build({ stdin: { contents: code, resolveDir: process.cwd() }, bundle: true, write: false }))
      .outputFiles[0].text;
  const page = await open(t);
  const worker = await pack(`import {Element,Mot} from 'motmot/core';
  class WorkerTile extends Element {
    render(){return b=>b.rect([0,0,12,12],{fillStyle:this.props.ink});}
    rendered(){self.postMessage({event:'paint',data:Array.from(this.context.getImageData(1,1,1,1).data)});}
  }
  new Mot([new WorkerTile({canvas:'tile',width:12,height:12})]);`);
  await page.addScriptTag({
    content: await pack("import {WorkerBridge} from 'motmot/core'; window.Bridge=WorkerBridge;"),
  });
  const result = await page.evaluate(async (source) => {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const bridge = new window.Bridge(url, { tile: document.createElement('canvas') });
    try {
      return await new Promise((resolve, reject) => {
        bridge.on.paint = resolve;
        bridge.worker.onerror = (e) => reject(Error(e.message));
        setTimeout(() => reject(Error('worker timed out')), 3000);
        bridge.render({ ink: '#207060' });
      });
    } finally {
      bridge.destroy();
      URL.revokeObjectURL(url);
    }
  }, worker);
  assert.deepEqual(result, [32, 112, 96, 255]);
});

test('scrolling keeps only visible custom cells alive and repaints at most a window', async (t) => {
  const page = await open(t);
  const bundle = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
    import {TableElement} from 'motmot-table';
    import {Badge} from 'motmot-ui/layers';
    window.runWindowCheck=()=>{
      const canvas=document.createElement('canvas');
      const table=new TableElement({canvas,width:200,height:400});
      let calls=0;
      const data=Array.from({length:100000},(_,i)=>({i}));
      const dataConfig={i:{label:'ID',width:200,formatter:row=>{
        calls++;
        return {element:Badge,config:{width:100,height:24},props:{text:String(row.i)}};
      }}};
      table.init({data,dataConfig,config:{rowHeight:50},scrollTop:0});
      const first=Object.values(table.childMap);
      const samples=[];
      for(const scrollTop of [12345,2300000,5000000]) {
        calls=0;
        table.init({data,dataConfig,config:{rowHeight:50},scrollTop});
        samples.push([calls,Object.keys(table.childMap).length]);
      }
      const result={samples,released:first.every(node=>node.disposed),height:canvas.height};
      table.destroy();
      return result;
    };
  `,
    },
    bundle: true,
    write: false,
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  assert.deepEqual(await page.evaluate(() => window.runWindowCheck()), {
    samples: [
      [9, 9],
      [8, 8],
      [8, 8],
    ],
    released: true,
    height: 400,
  });
});

test('sortRows respects the requested collation and preserves the source', () => {
  const rows = [{ name: 'ä' }, { name: 'z' }, { name: 'a' }];
  const sort = { key: 'name', direction: 1 };
  assert.deepEqual(
    sortRows(rows, sort, 'sv').map((r) => r.name),
    ['a', 'z', 'ä']
  );
  assert.deepEqual(
    sortRows(rows, sort, 'en').map((r) => r.name),
    ['ä', 'a', 'z']
  );
  assert.equal(rows[0].name, 'ä');
});

test('Switch paints a moving thumb at DPR 2, snaps on opt-out and cancels a pending frame', async (t) => {
  const page = await browser.newPage({ reducedMotion: 'no-preference' });
  t.after(() => page.close());
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), contents: "import {Switch} from 'motmot-ui/layers';window.Toggle=Switch;" },
    bundle: true,
    write: false,
  });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const result = await page.evaluate(async () => {
    let time = 0,
      paints = 0;
    performance.now = () => time;
    const canvas = document.createElement('canvas');
    const control = new window.Toggle({ canvas, width: 60, height: 26, pixelRatio: 2 });
    control.updated = () => paints++;
    const props = { onChange: () => {}, theme: { surface: '#ffffff', border: '#222222', accent: '#222222' } };
    const sample = () => [13, 30, 47].map((x) => canvas.getContext('2d').getImageData(2 * x, 26, 1, 1).data[0]);
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    control.init({ ...props, value: false });
    const initial = sample();
    control.init({ ...props, value: true });
    await Promise.resolve();
    time = 62;
    await frame();
    const middle = sample();
    // At the halfway point the thumb should still be a 20px circle at 2x DPR.
    const scan = canvas.getContext('2d').getImageData(0, 26, 120, 1).data;
    const diameter = scan.filter((v, i) => i % 4 === 0 && v > 144).length;
    control.init({ ...props, value: true, motion: false });
    const final = sample();
    control.init({ ...props, value: false, motion: true });
    const count = paints;
    control.destroy();
    await frame();
    return { initial, middle, diameter, final, stopped: count === paints };
  });
  assert.deepEqual(result, {
    initial: [255, 34, 34],
    middle: [34, 255, 34],
    diameter: 40,
    final: [34, 34, 255],
    stopped: true,
  });
});
