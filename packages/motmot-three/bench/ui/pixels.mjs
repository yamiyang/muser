import { PNG } from 'pngjs';
import { width, height, background, foreground, colors } from './model.mjs';

function rgb(hex) {
  const value = parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}
const palette = colors.map(rgb),
  ink = rgb(foreground),
  gap = rgb(background);
function boundary(x, y, w, h) {
  if (x === 0 || x === w - 1 || y === 0 || y === h - 1) return 2;
  if ((x === 1 || x === w - 2) && (y === 1 || y === h - 2)) return 1;
  return 0;
}

// Check every pixel, including the gaps and the unedited cells. uikit's
// panel shader antialiases its inside edges even with MSAA disabled. Never
// tolerate a displaced bar, missing panel, or changed colour in the centre.
export function validate(bytes, spec, values, uikit) {
  const png = PNG.sync.read(bytes);
  if (png.width !== width || png.height !== height) return { valid: false, reason: 'viewport' };
  const { cols, dx, dy, w, h, barH, lengths } = spec;
  let maxDelta = 0,
    edgePixels = 0,
    flatPixels = 0;
  const data = png.data;
  for (let i = 0; i < values.length; i++) {
    const x0 = (i % cols) * dx,
      y0 = Math.floor(i / cols) * dy;
    const length = lengths[values[i]],
      fill = palette[values[i]];
    for (let y = 0; y < dy; y++) {
      const v = y - (h - 2 - barH);
      for (let x = 0; x < dx; x++) {
        const u = x - 2;
        const meter = v >= 0 && v < barH && u >= 0 && u < length;
        const tile = x < w && y < h;
        const expected = meter ? ink : tile ? fill : gap;
        const p = ((y0 + y) * width + x0 + x) * 4;
        const delta = Math.max(
          Math.abs(data[p] - expected[0]),
          Math.abs(data[p + 1] - expected[1]),
          Math.abs(data[p + 2] - expected[2]),
          255 - data[p + 3]
        );
        if (!delta) continue;
        const edge = meter ? boundary(u, v, length, barH) : tile ? boundary(x, y, w, h) : 0;
        const limit = uikit ? (edge === 2 ? 112 : edge === 1 ? 12 : 1) : 0;
        if (
          delta > limit ||
          (meter && u === Math.floor(length / 2) && v === Math.floor(barH / 2) && delta > 12)
        )
          return {
            valid: false,
            reason: { i, x, y, delta, edge, limit, actual: Array.from(data.subarray(p, p + 3)), expected },
          };
        if (edge) edgePixels++;
        else flatPixels++;
        maxDelta = Math.max(maxDelta, delta);
      }
    }
  }
  return { valid: true, maxDelta, edgePixels, flatPixels };
}
