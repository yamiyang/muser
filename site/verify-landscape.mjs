import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright';

test('phone landscape paints 15 distinct, repeatable prints inside the caller’s clip', async (t) => {
  const source = await readFile(
    new URL('../packages/motmot-three/example/phone-landscape.js', import.meta.url),
    'utf8'
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const count = await page.evaluate(async (source) => {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const { paintLandscape } = await import(url);
    URL.revokeObjectURL(url);

    // Leave transparent guard bands around the phone's default print area.
    const canvas = new OffscreenCanvas(410, 600);
    const c = canvas.getContext('2d', { willReadFrequently: true });
    const { width, height } = canvas;
    const prints = new Map();
    const equal = (a, b) => a.every((word, i) => word === b[i]);
    function state() {
      return JSON.stringify([
        c.getTransform(),
        c.fillStyle,
        c.strokeStyle,
        c.lineWidth,
        c.globalAlpha,
        c.globalCompositeOperation,
      ]);
    }

    function draw(city, hour, name) {
      c.clearRect(0, 0, width, height);
      c.save();
      c.beginPath();
      c.rect(2, 2, width - 4, height - 4);
      c.clip();
      c.translate(10, 5);
      c.fillStyle = '#abcdef';
      c.strokeStyle = '#123456';
      c.lineWidth = 7;
      const before = state();
      paintLandscape(c, city, hour);
      if (before !== state()) throw new Error(name + ' changed the caller’s drawing state');

      const rgba = c.getImageData(0, 0, width, height).data;
      let dark = 0,
        light = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          const inside = x >= 10 && x < 400 && y >= 280 && y < 583;
          if (rgba[i + 3] !== (inside ? 255 : 0))
            throw new Error(name + ' incorrect coverage at ' + x + ', ' + y);
          if (!inside) continue;
          if (rgba[i] < 50 && rgba[i + 1] < 50 && rgba[i + 2] < 50) dark++;
          if (rgba[i] > 220 && rgba[i + 1] > 220 && rgba[i + 2] > 220) light++;
        }
      }
      if (Math.min(dark, light) < 390 * 303 * 0.01) throw new Error(name + ' missing ink or paper');

      // A subsequent paint must reach beyond the landscape, but stop at our own clip.
      c.fillRect(-10, -5, width, height);
      const after = c.getImageData(0, 0, width, height).data;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const expected = x >= 2 && x < width - 2 && y >= 2 && y < height - 2;
          const i = (y * width + x) * 4;
          if (after[i + 3] !== (expected ? 255 : 0) || (expected && after[i] !== 0xab))
            throw new Error(name + ' leaked or discarded the caller’s clip');
        }
      }
      c.restore();
      return new Uint32Array(rgba.buffer);
    }

    // Interleave other scenes before repainting, so stale state cannot hide.
    for (let pass = 0; pass < 2; pass++) {
      for (const [city, place] of ['Guilin', 'West Lake', 'Huangshan'].entries()) {
        for (const [hour, time] of ['06', '10', '14', '18', '22'].entries()) {
          const name = place + ' ' + time + ':00';
          const pixels = draw(city, hour, name);
          if (pass) {
            if (!equal(pixels, prints.get(name))) throw new Error(name + ' changed on repaint');
          } else {
            for (const [other, frame] of prints)
              if (equal(pixels, frame)) throw new Error(name + ' duplicates ' + other);
            prints.set(name, pixels);
          }
        }
      }
    }
    return prints.size;
  }, source);
  assert.equal(count, 15);
});
