// Production NativeGrid and an identical component tree with one state and
// painter per cell. Optional baseline is a trusted, built motmot checkout.
const { build } = require('esbuild');
const { chromium } = require('playwright');
const { readFileSync, statSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const assert = require('node:assert/strict');
const { cpus } = require('node:os');
const { parseArgs } = require('node:util');
const grid = `
import {createApp,component,column,row} from 'motmot'
import {raceTile} from '../../../examples/react/RaceTile'
export function createNativeGrid(canvas,{rows,cols}){
  const app=createApp(canvas,{width:cols*30,height:rows*26,pixelRatio:1})
  let previous,versions
  const Cell=component('canvas', ()=>({ctx:c,props:{i}})=>{
    const cell=raceTile(i,versions[i].value,cols,rows)
    c.fillStyle=cell.backgroundColor
    c.beginPath()
    c.moveTo(3,0)
    c.arcTo(28,0,28,24,3)
    c.arcTo(28,24,0,24,3)
    c.arcTo(0,24,0,0,3)
    c.arcTo(0,0,28,0,3)
    c.closePath()
    c.fill()
    c.font='400 12px monospace'
    c.fillStyle=cell.color
    c.textAlign='center'
    c.textBaseline='middle'
    c.fillText(cell.value,14,12)
  })
  const Grid=component(({signal})=>{
    versions=previous.map(value=>signal(value))
    return ()=>column({style:{height:rows*26}},...Array.from({length:rows},(_,r)=>
      row({key:r,style:{height:26,gap:2}},...Array.from({length:cols},(_,col)=>
        Cell({key:col,i:r*cols+col,width:28,height:24})
      ))
    ))
  })
  return {
    render(values){
      if(!previous){previous=values;app.render(Grid());return}
      for(let i=0;i<values.length;i++) if(values[i]!==previous[i])versions[i].value=values[i]
      previous=values
      return app.flush()
    },
    stats:()=>app.stats()
  }
}`;
async function bundle(mode, baseline) {
  if (mode === 'element' && baseline) return readFileSync(baseline, 'utf8');
  let contents =
    mode === 'element' ? "export { createNativeGrid } from '../../../examples/react/NativeGrid'" : grid;
  let resolveDir = __dirname;
  if (mode === 'prior') {
    if (statSync(baseline).isFile()) return readFileSync(baseline, 'utf8');
    // Let the prior workspace resolve its own package exports (including
    // motmot/core), but keep the tile data function identical on both sides.
    resolveDir = resolve(baseline, 'test');
    assert.equal(
      JSON.parse(readFileSync(resolve(baseline, 'package.json'), 'utf8')).name,
      'motmot-native-tests'
    );
    contents = grid.replace(
      "'../../../examples/react/RaceTile'",
      JSON.stringify(resolve(__dirname, '../../../examples/react/RaceTile'))
    );
  }
  const result = await build({
    stdin: { contents, resolveDir, loader: 'ts' },
    bundle: true,
    minify: true,
    format: 'iife',
    globalName: 'arena',
    write: false,
    target: 'es2020',
    supported: { 'class-field': true },
  });
  return result.outputFiles[0].text;
}
async function trial({ size, probe }) {
  const rows = size === 240 ? 12 : 40,
    cols = size / rows;
  const canvas = document.querySelector('canvas');
  const seen = new Set();
  if (probe)
    for (const C of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
      for (const key of ['fill', 'fillText', 'drawImage', 'clearRect']) {
        const fn = C.prototype[key];
        C.prototype[key] = function (...args) {
          seen.add(this.canvas);
          return fn.apply(this, args);
        };
      }
    }
  let state = Array(size).fill(0);
  const start = performance.now();
  const board = arena.createNativeGrid(canvas, { rows, cols, cache: true, direct: true });
  board.render(state);
  const mount = performance.now() - start;
  const surfaces = seen.size;
  const stats = board.stats?.();
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  let step = 0;
  const samples = [];
  if (!probe)
    for (const count of [size / 10, size]) {
      const spans = [];
      await frame();
      for (let j = 0; j < 24; j++) {
        state = state.slice();
        for (let i = 0; i < count; i++) state[((step * count + i) * 73) % size]++;
        step++;
        const begin = performance.now();
        const work = board.render(state);
        // NativeGrid flushes synchronously. motmot completes at the next
        // browser callback. Keep one frame in flight in both cases.
        if (work?.then) await work;
        else await frame();
        if (j >= 8) spans.push(performance.now() - begin);
      }
      samples.push(spans);
    }
  const copy = document.createElement('canvas');
  copy.width = cols * 30;
  copy.height = rows * 26;
  if (canvas.width !== copy.width || canvas.height !== copy.height) throw Error('Incorrect size');
  const ctx = copy.getContext('2d');
  ctx.drawImage(canvas, 0, 0);
  const bytes = ctx.getImageData(0, 0, copy.width, copy.height).data;
  let a = 2166136261,
    b = 5381;
  for (const byte of bytes) {
    a = Math.imul(a ^ byte, 16777619);
    b = (Math.imul(33, b) + byte) | 0;
  }
  return {
    mount,
    samples,
    stats,
    after: board.stats?.(),
    hash: [a, b],
    surfaces: probe ? surfaces : undefined,
  };
}
const median = (list) => {
  const a = [...list].sort((a, b) => a - b);
  return (a[a.length >> 1] + a[(a.length - 1) >> 1]) / 2;
};
async function run() {
  const { values } = parseArgs({
    options: {
      baseline: { type: 'string' },
      element: { type: 'string' },
      out: { type: 'string' },
      rounds: { type: 'string', default: '6' },
      angle: { type: 'string' },
    },
  });
  const rounds = Number(values.rounds);
  assert(Number.isInteger(rounds) && rounds >= 1 && rounds <= 60);
  const args = values.angle ? ['--enable-gpu', '--use-angle=' + values.angle] : [];
  const browser = await chromium.launch({ args });
  try {
    const modes = values.baseline ? ['prior', 'auto', 'element'] : ['element', 'auto'];
    const bundles = Object.fromEntries(
      await Promise.all(
        modes.map(async (m) => [m, await bundle(m, m === 'element' ? values.element : values.baseline)])
      )
    );
    const trials = [],
      summary = [];
    for (const size of [240, 2400]) {
      for (let i = 0; i <= rounds; i++) {
        let hash;
        const order = modes.slice(i % modes.length).concat(modes.slice(0, i % modes.length));
        if (Math.floor(i / modes.length) % 2) order.reverse();
        for (const mode of order) {
          const page = await browser.newPage({
            viewport: { width: 1850, height: 1100 },
            deviceScaleFactor: 1,
          });
          await page.setContent('<body style="margin:0"><canvas></canvas></body>');
          await page.addScriptTag({ content: bundles[mode] });
          const data = await page.evaluate(trial, { size, probe: i === rounds });
          await page.close();
          hash ??= data.hash;
          assert.deepEqual(data.hash, hash, mode + ' final RGBA mismatch');
          if (mode !== 'element') {
            assert.equal(data.after.layouts, 1);
            assert.equal(data.after.draws, size + (i === rounds ? 0 : 24 * (size + size / 10)));
          }
          if (mode === 'auto') assert.equal(data.stats.batchedPainters, size);
          trials.push({ size, mode, i, ...data });
        }
      }
      for (const mode of modes) {
        const rows = trials.filter((r) => r.size === size && r.mode === mode);
        const probe = rows.pop();
        const middle = (map) => +median(rows.map(map)).toFixed(3);
        summary.push({
          size,
          mode,
          mount: middle((r) => r.mount),
          update10: middle((r) => median(r.samples[0])),
          update100: middle((r) => median(r.samples[1])),
          surfaces: probe.surfaces,
        });
      }
    }
    console.table(summary);
    if (values.out)
      writeFileSync(
        values.out,
        JSON.stringify(
          { browser: browser.version(), cpu: cpus()[0].model, args, rounds, unit: 'ms', summary, trials },
          null,
          2
        ) + '\n'
      );
  } finally {
    await browser.close();
  }
}
module.exports = { bundle, median };
if (require.main === module)
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
