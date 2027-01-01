# Renderer benchmark data

Edit [renderer-comparison.json](renderer-comparison.json) with measured numbers in the order of each group's `renderers`. Leave unmeasured cells as `null`. Set `report` to the published run report for each group once available. Run `node scripts/update-benchmark-tables.mjs` to refresh both main READMEs. The website reads the same JSON when it builds. The homepage and the README performance sections also show results from the latest recorded React DOM grid run.

- **2D:** Match the interface, data, interactions, visible content and output resolution. Render [React Three Fiber + UIKit](https://github.com/pmndrs/uikit) front-on with an orthographic camera. Use production builds and equivalent optimizations for each renderer.
- **3D:** Use the same 1,000 cars, geometry, materials, camera path, lighting and 4,000 independently animated wheels. Allow equivalent culling and instancing wherever supported.
- **Timing:** Measure the first visible frame from a cold load. Measure p95 state updates from a change to the resulting renderer commit. Scroll and camera metrics use frame-to-frame intervals. Measure input to visible update separately. Record whether the reported draw call count is a typical frame or a median.
- **Evidence:** Include hardware, browser/version, viewport, DPR, renderer and dependency versions, sample count and source revision with the raw data. Keep the existing measured React DOM grid report separate from these scenarios.
