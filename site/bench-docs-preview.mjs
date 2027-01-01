import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFile, stat } from 'node:fs/promises';
import { cpus, platform, arch } from 'node:os';
import { chromium } from 'playwright';
import { serveSite } from './test-support/server.mjs';

const options = Object.fromEntries(process.argv.slice(2).map(option => option.replace(/^--/, '').split('=')));
const pairs = Number(options.rounds ?? 8);
assert.ok(Number.isInteger(pairs) && pairs >= 2);
const cases = [
  { device: 'desktop', width: 1360, height: 900, ratio: 1, touch: false },
  { device: 'mobile', width: 390, height: 844, ratio: 3, touch: true },
];
const paths = {
  current: '?lang=zh#/docs/quickstart',
  preview: 'docs-preview/index.html?lang=zh&measure=1',
};
const distance = 780;
function percentile(values, p) {
  const order = [...values].sort((a, b) => a - b);
  return order[Math.max(0, Math.ceil(order.length * p) - 1)];
}
const round = n => Math.round(n * 100) / 100;
const site = await serveSite();
const browser = await chromium.launch({ args: ['--disable-accelerated-2d-canvas'] });
try {
  async function measure(mode, config) {
    const page = await browser.newPage({
      viewport: { width: config.width, height: config.height }, deviceScaleFactor: config.ratio,
      isMobile: config.touch, hasTouch: config.touch, reducedMotion: 'reduce',
    });
    const errors = [];
    page.setDefaultTimeout(9000);
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.addInitScript(() => {
        window.docFrame = 0;
        const findTutorial = () => {
          const canvas = document.querySelector('#docs-preview,#site');
          const items = canvas?.motmotSemantics?.snapshot().items;
          if (items?.some(item => item.name === '做一个收藏按钮')) window.docFrame = performance.now();
          else requestAnimationFrame(findTutorial);
        };
        requestAnimationFrame(findTutorial);
      });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Performance.enable');
      await page.goto(site.url + paths[mode]);
      await page.waitForFunction(() => window.docFrame && performance.getEntriesByName('first-contentful-paint').length);
      const first = await page.evaluate(() => ({
        fcp: performance.getEntriesByName('first-contentful-paint')[0].startTime,
        title: window.docFrame,
      }));
      // Settle the first draw and browser layers before measuring input.
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.evaluate(() => {
        const frames = [];
        let previous = 0;
        let handle;
        function animate(now) {
          if (previous) frames.push(now - previous);
          previous = now;
          handle = requestAnimationFrame(animate);
        }
        handle = requestAnimationFrame(animate);
        window.finishFrames = () => { cancelAnimationFrame(handle); return frames; };
      });
      const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value]));
      const before = await metrics();
      await cdp.send('Input.synthesizeScrollGesture', {
        x: config.touch ? 190 : 830, y: Math.round(config.height * 0.74),
        yDistance: -distance, speed: 840, preventFling: true,
        gestureSourceType: config.touch ? 'touch' : 'mouse',
      });
      const after = await metrics();
      const results = await page.evaluate(() => ({
        frames: window.finishFrames(),
        offset: window.docsPreviewMetrics?.().scrollTop ?? window.scrollY,
      }));
      assert.ok(results.frames.length > 20, mode + ' only recorded ' + results.frames.length + ' frames');
      assert.ok(results.offset > 550 && results.offset < 950, mode + ' scrolled ' + results.offset);
      assert.deepEqual(errors, []);
      return {
        fcp: round(first.fcp),
        title: round(first.title),
        p95: round(percentile(results.frames, 0.95)),
        over20: round(100 * results.frames.filter(x => x > 20).length / results.frames.length),
        task: round((after.TaskDuration - before.TaskDuration) * 1000),
        offset: round(results.offset),
        frames: results.frames.length,
      };
    } finally {
      await page.close();
    }
  }
  const report = {
    revision: execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(),
    platform: platform() + '/' + arch(), cpu: cpus()[0].model,
    chromium: browser.version(), pairs, distance, generated: new Date().toISOString(),
    htmlBytes: {
      current: (await stat(new URL('dist/index.html', import.meta.url))).size,
      preview: (await stat(new URL('dist/docs-preview/index.html', import.meta.url))).size,
    },
    devices: [],
  };
  for (const config of cases) {
    const samples = { current: [], preview: [] };
    for (let i = 0; i < pairs; i++) {
      for (const mode of i % 2 ? ['preview', 'current'] : ['current', 'preview']) {
        const record = await measure(mode, config);
        samples[mode].push(record);
        console.error(config.device, i + 1, mode, record);
      }
    }
    const median = Object.fromEntries(Object.entries(samples).map(([mode, runs]) =>
      [mode, Object.fromEntries(Object.keys(runs[0]).map(key => {
        const values = runs.map(run => run[key]).sort((a,b) => a-b);
        const middle = Math.floor(values.length / 2);
        return [key, round(values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2)];
      }))]));
    report.devices.push({ ...config, median, samples });
  }
  const json = JSON.stringify(report, null, 2) + '\n';
  if (options.out) await writeFile(options.out, json);
  console.log(json);
} finally {
  await browser.close();
  await site.close();
}
