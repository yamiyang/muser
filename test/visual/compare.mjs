import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

export function compare(name, actualBytes, update, root = import.meta.url) {
  const baseline = new URL(`baselines/${name}.png`, root);
  const results = new URL(`results/${name}/`, root);
  const save = (file, data) => {
    mkdirSync(results, { recursive: true });
    writeFileSync(new URL(file, results), data);
  };

  const actual = PNG.sync.read(actualBytes);
  if (update) {
    mkdirSync(new URL('baselines/', root), { recursive: true });
    writeFileSync(baseline, actualBytes);
    return;
  }
  if (!existsSync(baseline)) {
    save('actual.png', actualBytes);
    assert.fail(`Missing baseline for ${name}. Review ${fileURLToPath(results)}actual.png first.`);
  }

  const expectedBytes = readFileSync(baseline);
  const expected = PNG.sync.read(expectedBytes);
  const { width, height, data } = actual;
  const sizeChanged = width !== expected.width || height !== expected.height;
  if (!sizeChanged && data.equals(expected.data)) return;

  save('actual.png', actualBytes);
  save('expected.png', expectedBytes);
  const location = `See ${fileURLToPath(results)}`;
  if (sizeChanged) {
    assert.fail(`Expected ${expected.width}×${expected.height}, got ${width}×${height}. ${location}`);
  }

  // Compare raw RGBA, including transparent pixels. Fade unchanged areas for context.
  const diff = new PNG({ width, height });
  let changed = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data.readUInt32BE(i) !== expected.data.readUInt32BE(i)) {
      diff.data.writeUInt32BE(0xff1744ff, i);
      changed++;
    } else {
      const gray = 190 + Math.round((data[i] + data[i + 1] + data[i + 2]) / 12);
      diff.data.fill(gray, i, i + 3);
      diff.data[i + 3] = 255;
    }
  }
  save('diff.png', PNG.sync.write(diff));
  assert.fail(`${changed} / ${width * height} pixels differ. ${location}`);
}
