# Runtime guide

[简体中文](doc/INTERNAL.MD) · [Quick start](packages/native/README.md) · [Rendering tests](test/visual/README.md)

For application UI, start with [component and painter](https://yamiyang.github.io/kinyo/?lang=en#/docs/start). This guide covers low-level Element rendering and placement.

## One component, two placements

The child below draws one dot. Its parent places that canvas twice. Both placements share an instance and its state. Give the dots separate keys if they should change independently.

```ts
import { Element, useElement, type Brush } from '@kinyo/ui/core';

class Dot extends Element<{ color: string }> {
  render() {
    return (b: Brush) => {
      b.circle([8, 8, 7], { fillStyle: this.props.color });
    };
  }
}

class Pair extends Element {
  render() {
    const dot = useElement(Dot, { key: 'pin', width: 16, height: 16, alpha: true });
    return () => {
      dot({ color: '#ef581e' }).paste({ x: 8, y: 8 }).paste({ x: 40, y: 8 });
    };
  }
}

new Pair({ canvas: document.querySelector('canvas')!, width: 64, height: 32 }).init({});
```

`useElement` runs in a rendering parent. A stable key preserves a child across redraws. `paste` records a placement for both composition and hit testing. Apply `rotate({ angle })` before placement to rotate around the top left in radians. Use `slot(draw, name)` to supply content for a child's `this.slot(name)` and `process(effect)` for a post-paste drawing operation.

## From a change to a frame

Kinyo classifies properties at the point of use. A user prop named `rotation` has no special behavior.
The [Canvas tables](src/render/properties.ts) distinguish pixel changes from movement, clipping and hit
updates. A plain rotated child can block direct updates inside its conservative footprint while distant
siblings remain eligible. The [Three.js adapter](packages/motmot-three/src/properties.ts) validates
the final world matrices, shared resources and visibility before reusing instance slots. Components
keep their existing render functions and lifecycle.

1. `init(props)` merges top-level properties. Pass `undefined` explicitly to clear an old value. `setState(patch)` applies changes and returns a promise. Compare nested data by replacing the containing reference.
2. Kinyo records the top-level keys each painter reads. Read `this.props` and `this.state` inside the function returned by `render`. Capturing a primitive outside it loses that dependency. A field with no readers can change without scheduling a frame.
3. A root batches pending frame requests. When `render` returns several painters, each draws its complete layer into a separate buffer. Kinyo redraws dirty layers and composites all layers in declaration order. Draw through the supplied `Brush` to target the active buffer.
4. The event system uses the recorded placements to convert a hit into local coordinates. `addEventListener` returns an unsubscribe function. `in` and `out` track hover. Use `event.stopPropagation()` to stop bubbling.

### When an update completes

`setState` merges top-level fields immediately, comparing values with `Object.is`. Writes on a root with a pending frame share its completion, even for repeated values. The promise tracks execution of that batch of drawing commands. Browser presentation can happen later. A write with no readers or pending frame can complete immediately.

```ts
const update = row.setState({ order: { ...row.state.order, status: 'shipped' } });
await update;
```

- Read state inside the painter. Painters can subscribe to top-level state on another component bound to the same tree. Multiple placements of one instance retain the fields read by each drawing. Pass shared data explicitly to separate roots.
- Keep the runtime's `state` object. Top-level assignments and deletions also check dependencies. Use `setState` to await completion and handle errors. Mutating a nested object or array in place preserves its reference and can leave the screen stale.
- Changing a field after reading it during paint schedules another frame. Avoid continuous writes from a painter. With `regions`, the content token must account for every input that affects the result.
- Failed frames reject the batch. A manual `app.flush()` also throws synchronously. State stays current. Retry with the same values once the cause is resolved. Business data and external effects are never rolled back automatically.
- Direct updates finish child painters before copying to the root. A plain parent composing private surfaces can also defer its copies. Raw contexts, early pixel reads, mixed brush commands and backend copy failures can leave partial pixels. Each root commits independently. Both `app.render()` and `app.flush()` attempt the remaining roots before rethrowing the first error. A successful root stays committed.
- `destroy()` cancels outstanding frames and settles their promises without painting. Cleanup proceeds after a failing hook and rethrows the first error at the end.

Run `npm run check` for [commit timing](test/runtime.test.ts) and frame-by-frame comparisons against native Canvas for [recovery](test/visual/scenes/recovery.ts) and [ordered lists](test/visual/scenes/ordered.ts).

The checks also cover worker errors in Chromium. After the visual test setup, install Firefox and WebKit with `./test/visual/node_modules/.bin/playwright install firefox webkit` and run `npm run test:cross` for all three engines. The [browser cases](test/visual/cross/scene.ts) compare pixels and hit targets at fractional pixel ratios. [Group tests](test/visual/cross/groups.ts) also cover overlap chains, interrupted frames and canvas references retained between frames.

## Sizing and cost

| Option | Use |
| --- | --- |
| `width`, `height` | Logical units. Use `resize(width, height)` when the host changes size. |
| `autoResize` | For a DOM canvas with both dimensions set by CSS (e.g. `width: 100%; height: 100%` in a sized container), follow its physical content box and device pixel ratio until detached or destroyed. Leaves CSS untouched. Defaults to `false`. |
| `pixelRatio` | Defaults to the device pixel ratio at creation. Call `root.resize(width, height, devicePixelRatio)` on screen changes. Descendants inheriting their scale via `useElement` update together. Explicit child ratios stay fixed. A `14pr` font scales with this ratio. Native context coordinates use physical pixels. |
| `passiveWheel: true` | Allow the browser to scroll without waiting for wheel handlers. Keep the default if a Kinyo wheel handler calls `preventDefault()`. |
| `alpha` | Allow a child surface to retain transparency. |
| `cache: false` | Repaint every time the child is placed. |
| `direct: true` | Enabled by default. Kinyo checks occlusion, transparency, coordinates and paint order along the ancestor chain, falling back to parent composition when needed. Set to `false` to disable direct rendering. |

With `autoResize`, use `config.width` and `config.height` for layout: they can be fractional. The root uses the browser's device-pixel content box where available and rounds fractional CSS dimensions otherwise. Keep borders, padding and transforms on a wrapper. Use `clientPoint(root, event)` for custom DOM handlers on the same grid as Kinyo picking.

For stationary text controls, `paste({ x, y, snapToPixel: true })` aligns the copy and hit bounds to the parent's pixel grid when both scales match. Use it on an untransformed context. Rotations, post-paste effects and explicit scale differences preserve normal placement. Leave snapping off for smooth subpixel motion.

Private canvases are allocated on demand. Simple repeated labels on transparent leaves can share a bounded bitmap cache from the first frame. Reading a child's `canvas` materializes private pixels and can rule out later fast paths. Avoid reading it just to measure a child.

When only part of a batch is covered, Kinyo can replay the overlapping children in paint order and copy the independent updates directly. This requires a stable single-layer root with plain, pixel-aligned placements. A transform, a custom drawing command or a dependency on another canvas can force normal composition. Keep painters free of side effects as a new dependency can cause a replay.

A full-size transparent layer costs about `width × height × pixelRatio² × 4` bytes for an RGBA buffer, before browser overhead. Split layers when the redraw work saved justifies this memory.

### How 2D commands reach the GPU

The default `auto` policy keeps the public Canvas 2D context and runs compatible batches on a private WebGL 2 surface. Keep using the same painters and state API. Integer, opaque hex fills and compatible clears are encoded in order. A private leaf can contribute several commands. For a rounded label, the shader combines solid pixels with the browser's exact corner and text samples. The final draw copies the result to the original target.

A brush operation that needs the native context first materializes the recorded commands. Gradients, transforms, overlapping effects and unsupported labels can use normal Canvas drawing or cached bitmaps. The renderer never calls the application painter a second time to recover from a rejected GPU batch. Automatic recording skips direct writes to an externally supplied root because other code may retain its context.

For diagnostics, `get2DBatchStats(canvas)` reports logical `commands`, successful `commandDraws`, total `instances`, `uploads` and fallbacks. One instance can combine several commands. `configure2DBatching('canvas')` disables GPU batching in this realm. `'webgl'` tests the bitmap compositor. `'native'` forces command attempts, even on external roots. Use it only in a controlled benchmark with no external clip or out-of-band context access. See [reproducing the measurements](examples/react/bench/README.md#compare-canvas-2d-and-webgl-2).

## Lifecycle and motion

`created` runs once after subclass fields exist and before the first paint. Use `beforeRender` and `rendered` for drawing hooks and `updated` for later paints. `smoothState(target, ms)` interpolates numeric fields. `infiniteState(steps)` increments them each frame. Save the returned functions to stop motion early.

Register a plugin with `app.use(plugin)`. A plugin may return a cleanup function. `app.destroy()` runs cleanups in reverse registration order and destroys the roots. Clear external timers and listeners in `destroyed`.

## Workers

Use `bridge.onerror` and `bridge.onmessageerror` for native errors and deserialization failures. `bridge.on.error` is a separate application message. `bridge.render()` posts a message without waiting for a frame. If you need acknowledgement, send one after a successful render. The bridge does not restart failed workers automatically.

Before getting a rendering context, pass a canvas to `new WorkerBridge(url, { tile: canvas })`. In the worker create a root with `canvas: 'tile'` and pass it to `new Mot([root])`. Call `bridge.render(props)` on the main thread. Transfer only cloneable data. DOM input events need their own forwarding. Call `bridge.destroy()` to terminate the worker. The [browser test](lab/verify.mjs) demonstrates a complete round trip.

## Moving from the original runtime

Use the public exports in [src/index.ts](src/index.ts). The low-level application class is `Mot`. Replace private `$` fields and deep imports. Move state reads into painters and replace incremental drawing with a complete image per layer. Use npm lockfiles and build the local packages before running examples. The [pre-rewrite tree](https://github.com/yamiyang/kinyo/tree/367e48b) remains available for migration.
