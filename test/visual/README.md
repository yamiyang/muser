# Visual regression tests

[简体中文](README_CN.md) · [Scenes](scenes) · [Approved frames](baselines)

The test harness bundles each scene from source, launches a separate Chromium page and captures the canvas as a PNG. It compares dimensions and decoded RGBA channels. Even one changed channel fails the test. PNG compression differences do not matter.

```sh
npm run test:visual:setup
npm run test:visual
npm run test:visual -- moved-child
node --test test/visual/pixel-grid.mjs
```

`pixel-grid.mjs` launches Chromium at native fractional display scales. It compares the child bitmap, the CSS-sized root and the final browser surface, including text and single-pixel lines. Set `CHROMIUM` to use a local executable.

## Read the result

Look in `test/visual/results/<scene>/` or download `canvas-diffs` from a failed Actions run. `actual.png` is the new frame. `expected.png` is the approved image. For matching dimensions, `diff.png` marks changed pixels in red. If the baseline is missing only the new frame is written.

## Add a scene

Create `scenes/square.ts`. Export a default function that accepts an HTML canvas. Draw a deterministic frame, awaiting `setState` for scheduled changes. Avoid random input, font dependencies and fixed delays.

```ts
import { Element, type Brush } from '../../../src/index';

class Square extends Element {
  render() {
    return ({ rect }: Brush) => {
      rect([8, 8, 48, 48], { fillStyle: '#0f766e' });
    };
  }
}

export default function draw(canvas: HTMLCanvasElement) {
  new Square({ canvas, width: 64, height: 64, alpha: true }).init({});
}
```

Run `npm run test:visual -- square`. Check the generated image. If the frame is correct, run `npm run test:visual:update -- square` and rerun the whole suite. Commit the scene and its PNG together. Baseline writes are disabled in CI.

The eleven core scenes cover transparency, dimensions, layer order, repeated and moving children, slots and direct updates. The `direct-auto` scene compares every update against full composition, including a moved parent and a later occluder. The `auto-compose` scene compares ordinary child placements against full painting after scrolling, direct updates, overlapping and repeated children, context reads, canvas replacement, scaling and a failed paint. The `shared-labels` scene compares both DPRs with ordinary composition and checks that repeated labels share sources while external reads, paths and additional painting remain isolated. The `regions` scene compares the retained frame with uncached drawing after each scroll, replacement, overlay and resize at DPR 2, including transparent pixels. A 2.46-megapixel strip checks forward and reverse wraparound against full drawing. The [website suite](../../site/verify.mjs) adds input, dropdown and slider geometry, plus a frame of MagneticTabs at 85 ms. Its four image tests omit system glyphs. The interaction tests keep text rendering enabled.
