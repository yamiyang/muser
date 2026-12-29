// Shared inputs and correctness checks for independent native and React builds.
export const width = 40,
  height = 32;
export function gridSize(size) {
  if (size === 240) return { rows: 12, columns: 20 };
  if (size === 2400) return { rows: 40, columns: 60 };
  throw new RangeError('--size must be 240 or 2400');
}
const colors = ['#344462', '#983e23'];
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
export function tile(index, version) {
  return {
    backgroundColor: colors[version % 2],
    color: '#ffffff',
    // Keep glyph count fixed when the grid grows past 1,000 tiles.
    value: String((index + version) % 1000).padStart(3, '0'),
  };
}

export function trial(dom, { rows, columns }, tilesPerStep, submit) {
  const count = rows * columns;
  let values = Array(count).fill(0);
  let step = 0;
  async function run(steps) {
    const samples = [];
    let time = await nextFrame();
    for (let n = 0; n < steps; n++) {
      values = values.slice();
      for (let i = 0; i < tilesPerStep; i++) values[(step++ * 73) % count]++;
      const stats = await submit(values);
      // Only one commit is in flight. Include missed refreshes in the interval.
      const next = await nextFrame();
      samples.push({ interval: next - time, ...stats });
      time = next;
    }
    return samples;
  }

  // Read pixels only after timing. A readback can change how Chromium backs a canvas.
  function verify() {
    const labels = document.querySelectorAll('span');
    const canvas = document.querySelector('canvas');
    if (dom ? labels.length !== count : canvas.width !== columns * width || canvas.height !== rows * height)
      throw new Error('Unexpected grid size');
    const raster = dom
      ? null
      : canvas.getContext('2d').getImageData(0, 0, columns * width, rows * height).data;
    const reference = document.createElement('canvas');
    reference.width = columns * width;
    reference.height = rows * height;
    const ctx = reference.getContext('2d');
    ctx.font = '400 13px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < count; i++) {
      const x = (i % columns) * width;
      const y = Math.floor(i / columns) * height;
      const { backgroundColor, value, color } = tile(i, values[i]);
      const expected = parseInt(backgroundColor.slice(1), 16);
      if (dom) {
        const label = labels[i];
        const rect = label.getBoundingClientRect();
        if (
          rect.x !== x ||
          rect.y !== y ||
          rect.width !== width ||
          rect.height !== height ||
          label.textContent !== value ||
          label.style.backgroundColor !==
            'rgb(' + [expected >> 16, (expected >> 8) & 255, expected & 255].join(', ') + ')'
        )
          throw new Error('DOM mismatch at tile ' + i);
      } else {
        ctx.fillStyle = backgroundColor;
        ctx.fillRect(x, y, width, height);
        ctx.fillStyle = color;
        ctx.fillText(value, x + width / 2, y + height / 2);
      }
    }
    if (raster) {
      const expected = ctx.getImageData(0, 0, reference.width, reference.height).data;
      const mismatch = raster.findIndex((v, i) => v !== expected[i]);
      if (mismatch !== -1) throw new Error('Canvas text or color mismatch at RGBA byte ' + mismatch);
    }
  }
  return { count, submit: () => submit(values), run, verify };
}
