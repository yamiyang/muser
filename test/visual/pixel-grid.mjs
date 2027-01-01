// Test the compositor as well as the canvas. A CDP viewport override can
// emulate DPR *after* rasterization, so set Chromium's actual display scale.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';

const bundle = await build({
  entryPoints: [fileURLToPath(new URL('../../src/index.ts', import.meta.url))],
  bundle: true,
  write: false,
  globalName: 'motmot',
});

for (const ratio of [1.1, 1.25, 1.5, 1.75, 2]) {
  test(`autoResize and child text survive composition at ${ratio}x`, async (t) => {
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM,
      args: [`--force-device-scale-factor=${ratio}`, '--window-size=803,601'],
    });
    t.after(() => browser.close());
    const page = await browser.newPage({ viewport: null });
    const cdp = await page.context().newCDPSession(page);
    await page.setContent(`<style>body { margin: 0; background: red }
      canvas { display: block; width: 141.46px; height: 75.24px }</style><canvas></canvas>`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    await page.evaluate(() => {
      const { Element, useElement } = motmot;
      class Label extends Element {
        render() {
          return () => {
            const c = this.context;
            c.fillStyle = 'white';
            c.fillRect(0, 0, c.canvas.width, c.canvas.height);
            c.fillStyle = 'black';
            c.font = `${13 * this.PR}px sans-serif`;
            c.fillText('Hi 你好', 1, 16 * this.PR);
            for (let x = 0; x < c.canvas.width; x += 2) c.fillRect(x, 0, 1, 4);
          };
        }
      }
      class Panel extends Element {
        render() {
          return () => {
            const c = this.context;
            c.fillStyle = 'white';
            c.fillRect(0, 0, c.canvas.width, c.canvas.height);
            c.fillStyle = 'black';
            for (let x = 0; x < c.canvas.width; x += 2) c.fillRect(x, 0, 1, 4);
            useElement(Label, { key: 'text', width: 87.65, height: 27.1 })({}).paste({
              x: 5.22,
              y: 9.55,
              snapToPixel: true,
            });
          };
        }
      }
      const canvas = document.querySelector('canvas');
      window.panel = new Panel({ canvas, autoResize: true });
      panel.init({});
    });
    for (const [width, height] of [
      ['141.46px', '75.24px'],
      ['100%', '100vh'],
      ['213.19px', '91.52px'],
    ]) {
      const { size, root, child, dpr, picked, center } = await page.evaluate(
        async ([width, height]) => {
          const canvas = panel.canvas;
          Object.assign(canvas.style, { width, height });
          const size = await new Promise((resolve) => {
            const observer = new ResizeObserver(([entry]) => {
              observer.disconnect();
              const { inlineSize, blockSize } = entry.devicePixelContentBoxSize[0];
              resolve([inlineSize, blockSize]);
            });
            observer.observe(canvas, { box: 'device-pixel-content-box' });
          });
          const label = panel.childMap.text;
          const rect = canvas.getBoundingClientRect();
          const point = motmot.clientPoint(panel, {
            clientX: rect.left + rect.width / 2,
            clientY: rect.top + rect.height / 2,
          });
          const x = Math.round(5.22 * panel.PR) / panel.PR;
          const y = Math.round(9.55 * panel.PR) / panel.PR;
          return {
            size,
            dpr: devicePixelRatio,
            root: canvas.toDataURL(),
            center: [point.x * panel.PR, point.y * panel.PR],
            child: Array.from(label.context.getImageData(0, 0, label.canvas.width, label.canvas.height).data),
            picked:
              motmot.pickAt(panel, x, y)?.target === label &&
              motmot.pickAt(panel, x - 0.01, y)?.target === panel,
          };
        },
        [width, height]
      );
      assert.ok(Math.abs(dpr - ratio) < 1e-6);
      const original = PNG.sync.read(Buffer.from(root.split(',')[1], 'base64'));
      // Capture the actual surface. A CSS viewport clip rounds innerWidth
      // before multiplying by DPR and can drop the last physical column.
      const shot = await cdp.send('Page.captureScreenshot');
      const screen = PNG.sync.read(Buffer.from(shot.data, 'base64'));
      assert.ok(
        screen.width >= original.width && screen.height >= original.height,
        `${screen.width}x${screen.height} vs ${size}`
      );
      assert.deepEqual([original.width, original.height], size);
      assert.ok(picked);
      assert.ok(center.every((value, i) => Math.abs(value - size[i] / 2) < 1e-6));
      const w = Math.round(87.65 * dpr),
        h = Math.round(27.1 * dpr);
      for (let i = 0; i < h; i++) {
        const start = ((i + Math.round(9.55 * dpr)) * original.width + Math.round(5.22 * dpr)) * 4;
        assert.ok(
          original.data
            .subarray(start, start + w * 4)
            .equals(Buffer.from(child.slice(i * w * 4, (i + 1) * w * 4))),
          `label row ${i}`
        );
      }
      for (let i = 0; i < original.height; i++) {
        const start = i * screen.width * 4;
        assert.ok(
          screen.data
            .subarray(start, start + original.width * 4)
            .equals(original.data.subarray(i * original.width * 4, (i + 1) * original.width * 4)),
          `composited row ${i}`
        );
      }
    }
  });
}
